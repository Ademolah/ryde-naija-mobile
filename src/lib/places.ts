import { api } from "@/lib/api";

export type CityCode = "LOS" | "ABV" | "PHC";
export type PlaceSource = "senddly" | "overture" | "osm" | "custom";
export type CoordPrecision = "exact" | "street" | "area" | "city";

export interface PlaceSuggestion {
  placeId: string;
  source: PlaceSource;
  cityCode: CityCode;
  name: string;
  subtitle: string | null;
  category: string;
  lat: number;
  lng: number;
  plusCode: string | null;
  verifiedByRider: boolean;
  usageCount: number;
  distanceKm: number | null;
  coordPrecision?: CoordPrecision;
}

export interface AutocompleteResponse {
  cityCode: CityCode;
  query: string;
  cached: boolean;
  attribution: string | null;
  suggestions: PlaceSuggestion[];
}

export const CITY_OPTIONS: ReadonlyArray<{
  code: CityCode;
  label: string;
}> = [
  { code: "LOS", label: "Lagos" },
  { code: "ABV", label: "Abuja" },
  { code: "PHC", label: "Port Harcourt" },
];

const CITY_FALLBACK_COORDS: Record<CityCode, { lat: number; lng: number }> = {
  LOS: { lat: 6.5244, lng: 3.3792 }, // Central Lagos (Yaba / Mainland)
  ABV: { lat: 9.0579, lng: 7.4951 }, // Central Abuja (CBD / Wuse)
  PHC: { lat: 4.8156, lng: 7.0498 }, // Central Port Harcourt
};

const CITY_NOISE_TERMS: Record<CityCode, ReadonlySet<string>> = {
  LOS: new Set(["lagos", "lagos state", "nigeria"]),
  ABV: new Set([
    "abuja",
    "fct",
    "fct abuja",
    "abuja fct",
    "federal capital territory",
    "nigeria",
  ]),
  PHC: new Set([
    "port harcourt",
    "ph",
    "phc",
    "rivers",
    "rivers state",
    "nigeria",
  ]),
};

export function getCityLabel(code: CityCode): string {
  return CITY_OPTIONS.find((c) => c.code === code)?.label ?? code;
}

/**
 * Straight-line Haversine distance × 1.35 urban road factor (1.0 km floor).
 * Used for instant FairBand quotes until a dedicated routing engine is wired.
 */
export function estimateRoadDistanceKm(
  from: { lat: number; lng: number },
  to: { lat: number; lng: number }
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(to.lat - from.lat);
  const dLng = toRad(to.lng - from.lng);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(from.lat)) *
      Math.cos(toRad(to.lat)) *
      Math.sin(dLng / 2) ** 2;
  const straightKm = 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(a)));
  const roadKm = straightKm * 1.35;
  return Math.max(1.0, Math.round(roadKm * 10) / 10);
}

export function formatPlaceAddress(place: PlaceSuggestion): string {
  if (place.source === "custom") {
    const trimmed = place.name.trim();
    const cityLabel = getCityLabel(place.cityCode);
    const hasCity = trimmed.toLowerCase().includes(cityLabel.toLowerCase());
    return (hasCity ? trimmed : `${trimmed}, ${cityLabel}`).slice(0, 200);
  }

  if (
    place.subtitle &&
    !place.name.toLowerCase().includes(place.subtitle.toLowerCase())
  ) {
    return `${place.name}, ${place.subtitle}`.slice(0, 200);
  }
  return place.name.slice(0, 200);
}

export function looksLikeSpecificAddress(raw: string): boolean {
  const trimmed = raw.trim();
  return (
    trimmed.includes(",") ||
    /^(?:(?:no\.?|number|plot|block|blk|flat|suite|apt|unit|shop|house|hse)\.?\s*)?\d+/i.test(
      trimmed
    )
  );
}

function stripLeadingAddressPrefix(segment: string): string {
  let cleaned = segment.trim();
  const prefixRegex =
    /^(?:(?:no\.?|number|plot|block|blk|flat|suite|apt|unit|shop|house|hse)\.?\s+[a-z0-9/-]+|\d+[a-z]?(?:\s*[-/]\s*\d+[a-z]?)?(?!\s+(?:road|rd|ave|avenue|street|st|close|crescent|cres|drive|dr|lane|ln)\b))(?:,?\s+|$)/i;

  for (let i = 0; i < 2; i++) {
    const next = cleaned.replace(prefixRegex, "").trim();
    if (next === cleaned) break;
    cleaned = next;
  }

  return cleaned;
}

function buildCustomSearchCandidates(
  rawQuery: string,
  cityCode: CityCode
): string[] {
  const noise = CITY_NOISE_TERMS[cityCode];
  const rawParts = rawQuery
    .split(",")
    .map((p) => stripLeadingAddressPrefix(p))
    .filter((p) => p.length >= 3 && !noise.has(p.toLowerCase()));

  const candidates: string[] = [];
  const pushUnique = (value: string) => {
    const clean = value.trim();
    if (clean.length < 3) return;
    if (noise.has(clean.toLowerCase())) return;
    if (!candidates.some((c) => c.toLowerCase() === clean.toLowerCase())) {
      candidates.push(clean);
    }
  };

  for (const part of rawParts) {
    pushUnique(part);
  }

  // If the user typed a full street + area without commas, also try shorter slices
  if (rawParts.length === 1) {
    const words = rawParts[0].split(/\s+/).filter(Boolean);
    if (words.length >= 4) {
      pushUnique(words.slice(0, 3).join(" "));
      pushUnique(words.slice(-2).join(" "));
    }
  }

  return candidates.slice(0, 3);
}

export function extractApiError(err: unknown, fallback: string): string {
  const maybeAxios = err as {
    response?: { data?: { message?: unknown } };
    message?: unknown;
  };
  if (typeof maybeAxios?.response?.data?.message === "string") {
    return maybeAxios.response.data.message;
  }
  if (typeof maybeAxios?.message === "string" && maybeAxios.message.length > 0) {
    return maybeAxios.message;
  }
  return fallback;
}

export async function searchPlaces(params: {
  q: string;
  cityCode: CityCode;
  lat?: number;
  lng?: number;
  limit?: number;
  signal?: AbortSignal;
}): Promise<AutocompleteResponse> {
  const res = await api.get("/places/autocomplete", {
    params: {
      q: params.q,
      city: params.cityCode,
      ...(typeof params.lat === "number" && typeof params.lng === "number"
        ? { lat: params.lat, lng: params.lng }
        : {}),
      limit: params.limit ?? 6,
    },
    signal: params.signal,
  });
  return res.data.data as AutocompleteResponse;
}

/**
 * Turns any custom typed address (e.g. "93 Muritala Eletu Way, Osapa London")
 * into a ready-to-book PlaceSuggestion without blocking the user.
 * Silently resolves street/area coordinates via autocomplete, falling back to
 * city-center coordinates if nothing matches or the request times out.
 */
export async function resolveCustomAddress(params: {
  rawQuery: string;
  cityCode: CityCode;
  biasCoords?: { lat: number; lng: number } | null;
  existingSuggestions?: PlaceSuggestion[];
}): Promise<PlaceSuggestion> {
  const trimmed = params.rawQuery.trim().slice(0, 180);
  const cityLabel = getCityLabel(params.cityCode);
  const candidates = buildCustomSearchCandidates(trimmed, params.cityCode);

  const buildResult = (
    lat: number,
    lng: number,
    coordPrecision: CoordPrecision,
    nearLabel?: string
  ): PlaceSuggestion => ({
    placeId: `custom:${params.cityCode}:${Date.now()}`,
    source: "custom",
    cityCode: params.cityCode,
    name: trimmed,
    subtitle: nearLabel
      ? `Exact address · Near ${nearLabel}`
      : `Exact address · ${cityLabel}`,
    category: "custom_address",
    lat,
    lng,
    plusCode: null,
    verifiedByRider: false,
    usageCount: 0,
    distanceKm: null,
    coordPrecision,
  });

  // Fast path: reuse an already-loaded suggestion if it matches the street segment
  const firstCandidate = candidates[0]?.toLowerCase();
  if (firstCandidate && params.existingSuggestions?.length) {
    const topMatch = params.existingSuggestions.find((item) =>
      item.name.toLowerCase().includes(firstCandidate)
    );
    if (topMatch) {
      return buildResult(topMatch.lat, topMatch.lng, "street", topMatch.name);
    }
  }

  // Silently look up street first, then area (capped at 3 fast requests)
  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 2500);

    try {
      const res = await searchPlaces({
        q: candidate,
        cityCode: params.cityCode,
        lat: params.biasCoords?.lat,
        lng: params.biasCoords?.lng,
        limit: 3,
        signal: controller.signal,
      });

      if (res.suggestions.length > 0) {
        const best = res.suggestions[0];
        return buildResult(
          best.lat,
          best.lng,
          i === 0 ? "street" : "area",
          best.name
        );
      }
    } catch {
      // Ignore transient errors and continue to next fallback
    } finally {
      clearTimeout(timeoutId);
    }
  }

  // Zero-friction fallback: city center coordinates
  const fallback = CITY_FALLBACK_COORDS[params.cityCode];
  return buildResult(fallback.lat, fallback.lng, "city");
}

export async function recordPlaceUse(placeId: string): Promise<void> {
  await api.post("/places/record-use", {
    placeId,
    verifiedByRider: false,
  });
}