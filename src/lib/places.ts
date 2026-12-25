import { api } from "@/lib/api";

export type CityCode = "LOS" | "ABV" | "PHC";
export type PlaceSource = "senddly" | "overture" | "osm";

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
}

export interface AutocompleteResponse {
  cityCode: CityCode;
  query: string;
  cached: boolean;
  attribution: string | null;
  suggestions: PlaceSuggestion[];
}

export interface SavePinPayload {
  name: string;
  area?: string | null;
  landmarkNote?: string | null;
  lat: number;
  lng: number;
  cityCode: CityCode;
}

export const CITY_OPTIONS: ReadonlyArray<{
  code: CityCode;
  label: string;
  sampleCoords: string;
}> = [
  { code: "LOS", label: "Lagos", sampleCoords: "6.4474, 3.4723" },
  { code: "ABV", label: "Abuja", sampleCoords: "9.0762, 7.4760" },
  { code: "PHC", label: "Port Harcourt", sampleCoords: "4.8234, 7.0526" },
];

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
  if (
    place.subtitle &&
    !place.name.toLowerCase().includes(place.subtitle.toLowerCase())
  ) {
    return `${place.name}, ${place.subtitle}`.slice(0, 200);
  }
  return place.name.slice(0, 200);
}

/** Parses pasted "lat, lng", "lat lng", or Google Maps / WhatsApp URLs. */
export function parseLatLngInput(
  raw: string
): { lat: number; lng: number } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const match =
    trimmed.match(/(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/) ??
    trimmed.match(/^(-?\d{1,2}\.\d+)\s+(-?\d{1,3}\.\d+)$/);

  if (!match) return null;

  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;

  return { lat, lng };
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
      limit: params.limit ?? 8,
    },
    signal: params.signal,
  });
  return res.data.data as AutocompleteResponse;
}

export async function savePinnedPlace(
  payload: SavePinPayload
): Promise<PlaceSuggestion & { created: boolean }> {
  const res = await api.post("/places/pin", payload);
  return res.data.data as PlaceSuggestion & { created: boolean };
}

export async function recordPlaceUse(placeId: string): Promise<void> {
  await api.post("/places/record-use", {
    placeId,
    verifiedByRider: false,
  });
}