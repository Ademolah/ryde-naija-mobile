import { useCallback, useEffect, useRef, useState } from "react";
import {
  Animated,
  AppState,
  Easing,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { ArrowLeft, Clock, Star } from "lucide-react-native";
import { api } from "@/lib/api";
import { formatCourierVehicleSummary } from "@/lib/auth-routing";
import { confirmAction, toast } from "@/lib/feedback";
import { getSocket } from "@/lib/socket";
import { supabase } from "@/lib/supabase";
import type { BikeType, VehicleClass } from "@/store/auth.store";
import {
  Coordinate,
  LiveMap,
  type NearbyCourierMarker,
} from "@/components/LiveMap";
import { Button } from "@/components/ui/Button";

const CITY_CENTERS: Array<{
  code: "LOS" | "ABV" | "PHC";
  lat: number;
  lng: number;
}> = [
  { code: "LOS", lat: 6.5244, lng: 3.3792 },
  { code: "ABV", lat: 9.0765, lng: 7.3986 },
  { code: "PHC", lat: 4.8156, lng: 7.0498 },
];

function inferCityCode(coord: Coordinate): "LOS" | "ABV" | "PHC" {
  let best: "LOS" | "ABV" | "PHC" = "LOS";
  let bestDistSq = Infinity;
  for (const city of CITY_CENTERS) {
    const dLat = coord.lat - city.lat;
    const dLng = coord.lng - city.lng;
    const distSq = dLat * dLat + dLng * dLng;
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      best = city.code;
    }
  }
  return best;
}

interface IncomingBidPayload {
  bidId: string;
  deliveryId: string;
  riderId: string;
  riderName: string;
  riderRating: number;
  riderRatingCount?: number;
  offeredFee: number;
  etaMinutes: number;
  expiresAt: string;
  ttlMs?: number;
  serverTime?: string;
  createdAt?: string;
  senderOfferFee?: number;
  isInitialOfferMatch?: boolean;
  vehicleClass?: VehicleClass;
  bikeType?: BikeType | null;
  vehicleFuelType?: string | null;
  plateNumber?: string | null;
  fleetTag?: string | null;
  vehicleMakeModel?: string;
}

interface ActiveBid extends IncomingBidPayload {
  expiresAtMs: number;
  totalMs: number;
  createdAtMs: number;
  receivedAtMs?: number;
}

interface DeliveryAssignedPayload {
  deliveryId: string;
  riderId: string;
  agreedDeliveryFee: number;
  pickupPin?: string;
  riderName?: string;
  riderRating?: number;
  riderRatingCount?: number;
  vehicleClass?: VehicleClass;
  bikeType?: BikeType | null;
  plateNumber?: string | null;
  fleetTag?: string | null;
  vehicleMakeModel?: string | null;
  acceptedVia?: "BID" | "DIRECT_ACCEPT";
  initialRiderLocation?: {
    lat: number;
    lng: number;
    heading?: number;
    updatedAt?: string;
  } | null;
}

interface DeliverySummary {
  trackingCode?: string;
  pickup?: Coordinate;
  dropoff?: Coordinate;
  pickupAddress?: string;
  dropoffAddress?: string;
  distanceKm?: number;
  senderOfferFee?: number;
  deliveryMode?: string;
}

const FALLBACK_BID_TTL_MS = 90_000;

function normalizeBid(payload: IncomingBidPayload): ActiveBid {
  const now = Date.now();
  const serverNowMs = payload.serverTime ? Date.parse(payload.serverTime) : NaN;
  const skewMs = Number.isFinite(serverNowMs) ? serverNowMs - now : 0;
  const rawExpiryMs = Date.parse(payload.expiresAt);
  const expiresAtMs = Number.isFinite(rawExpiryMs)
    ? rawExpiryMs - skewMs
    : now + (payload.ttlMs ?? FALLBACK_BID_TTL_MS);
  const totalMs =
    payload.ttlMs && payload.ttlMs > 0
      ? payload.ttlMs
      : Math.max(1000, expiresAtMs - now);
  const rawCreatedMs = payload.createdAt ? Date.parse(payload.createdAt) : NaN;
  const createdAtMs = Number.isFinite(rawCreatedMs)
    ? rawCreatedMs - skewMs
    : now;
  const riderRatingCount =
    typeof payload.riderRatingCount === "number" &&
    Number.isFinite(payload.riderRatingCount)
      ? payload.riderRatingCount
      : undefined;

  return {
    ...payload,
    offeredFee: Number(payload.offeredFee),
    riderRating: Number(payload.riderRating ?? 5),
    riderRatingCount,
    expiresAtMs,
    totalMs,
    createdAtMs,
  };
}

function sortBids(list: ActiveBid[]): ActiveBid[] {
  return [...list].sort((a, b) => {
    if (a.offeredFee !== b.offeredFee) return a.offeredFee - b.offeredFee;
    const aCount = a.riderRatingCount ?? 0;
    const bCount = b.riderRatingCount ?? 0;
    const aScore = aCount > 0 ? a.riderRating : 0;
    const bScore = bCount > 0 ? b.riderRating : 0;
    if (aScore !== bScore) return bScore - aScore;
    if (aCount !== bCount) return bCount - aCount;
    return a.createdAtMs - b.createdAtMs;
  });
}

function formatBidRating(rating: number, ratingCount?: number): string {
  if (ratingCount === 0) return "New";
  if (typeof ratingCount === "number" && ratingCount > 0) {
    return `${rating.toFixed(1)} (${ratingCount})`;
  }
  return rating.toFixed(1);
}

const ACTIVE_TRACKING_STATUSES = [
  "ASSIGNED",
  "RIDER_AT_PICKUP",
  "PICKED_UP",
  "IN_TRANSIT",
  "RIDER_AT_DROPOFF",
];

const CANCEL_REASONS: string[] = [
  "Changed my mind",
  "Wrong pickup address",
  "Wait time too long",
  "Found another rider",
];

function extractErrorMessage(err: unknown, fallback: string): string {
  const axiosData = (
    err as {
      response?: {
        data?: { message?: string; error?: { message?: string } };
      };
    }
  )?.response?.data;
  if (axiosData?.message) return axiosData.message;
  if (axiosData?.error?.message) return axiosData.error.message;
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === "object" && err !== null && "message" in err) {
    return String((err as { message: unknown }).message);
  }
  return fallback;
}

function formatNaira(amount: number): string {
  return `₦${Math.round(amount).toLocaleString("en-NG")}`;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "R";
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

function toCoord(lat: unknown, lng: unknown): Coordinate | undefined {
  const parseNum = (v: unknown): number => {
    if (typeof v === "number") return v;
    if (typeof v === "string" && v.trim() !== "") return Number(v);
    return NaN;
  };
  const latNum = parseNum(lat);
  const lngNum = parseNum(lng);
  if (
    !Number.isFinite(latNum) ||
    !Number.isFinite(lngNum) ||
    Math.abs(latNum) > 90 ||
    Math.abs(lngNum) > 180
  ) {
    return undefined;
  }
  return { lat: latNum, lng: lngNum };
}

function parseLocation(value: unknown): Coordinate | undefined {
  if (!value) return undefined;

  if (typeof value === "object") {
    const obj = value as {
      coordinates?: unknown;
      lat?: unknown;
      lng?: unknown;
      latitude?: unknown;
      longitude?: unknown;
    };
    if (Array.isArray(obj.coordinates) && obj.coordinates.length >= 2) {
      return toCoord(obj.coordinates[1], obj.coordinates[0]);
    }
    return toCoord(obj.lat ?? obj.latitude, obj.lng ?? obj.longitude);
  }

  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();

  if (trimmed.startsWith("{")) {
    try {
      return parseLocation(JSON.parse(trimmed));
    } catch {
      return undefined;
    }
  }

  const wktMatch = trimmed.match(
    /POINT\s*(?:ZM|Z|M)?\s*\(\s*([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)/i
  );
  if (wktMatch) {
    return toCoord(wktMatch[2], wktMatch[1]);
  }

  if (
    /^[0-9a-fA-F]+$/.test(trimmed) &&
    trimmed.length >= 42 &&
    trimmed.length % 2 === 0
  ) {
    const bytes = new Uint8Array(trimmed.length / 2);
    for (let i = 0; i < trimmed.length; i += 2) {
      bytes[i / 2] = parseInt(trimmed.slice(i, i + 2), 16);
    }
    const view = new DataView(bytes.buffer);
    const endian = bytes[0];
    if (endian !== 0 && endian !== 1) return undefined;
    const littleEndian = endian === 1;
    const geomType = view.getUint32(1, littleEndian);
    const baseType = geomType & 0x1fffffff;
    const isPoint =
      baseType === 1 ||
      baseType === 1001 ||
      baseType === 2001 ||
      baseType === 3001;
    if (!isPoint) return undefined;
    const hasSrid = (geomType & 0x20000000) !== 0;
    const offset = hasSrid ? 9 : 5;
    if (bytes.length < offset + 16) return undefined;
    const lng = view.getFloat64(offset, littleEndian);
    const lat = view.getFloat64(offset + 8, littleEndian);
    return toCoord(lat, lng);
  }

  return undefined;
}

function SearchingScanBar() {
  const progress = useRef(new Animated.Value(0)).current;
  const [trackWidth, setTrackWidth] = useState(280);

  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(progress, {
        toValue: 1,
        duration: 1450,
        easing: Easing.inOut(Easing.ease),
        useNativeDriver: true,
      })
    );
    loop.start();
    return () => loop.stop();
  }, [progress]);

  const segmentWidth = Math.max(72, trackWidth * 0.36);

  return (
    <View
      onLayout={(e) => {
        const w = e.nativeEvent.layout.width;
        if (w > 0) setTrackWidth(w);
      }}
      style={styles.scanTrack}
    >
      <Animated.View
        style={[
          styles.scanSegment,
          {
            width: segmentWidth,
            transform: [
              {
                translateX: progress.interpolate({
                  inputRange: [0, 1],
                  outputRange: [-segmentWidth, trackWidth],
                }),
              },
            ],
          },
        ]}
      />
    </View>
  );
}

function PulsingDot() {
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 900,
          easing: Easing.out(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 900,
          easing: Easing.in(Easing.ease),
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  return (
    <View style={styles.pulseWrap}>
      <Animated.View
        style={[
          styles.pulseRing,
          {
            opacity: pulse.interpolate({
              inputRange: [0, 1],
              outputRange: [0.5, 0],
            }),
            transform: [
              {
                scale: pulse.interpolate({
                  inputRange: [0, 1],
                  outputRange: [1, 2.2],
                }),
              },
            ],
          },
        ]}
      />
      <View style={styles.pulseCore} />
    </View>
  );
}

function OfferCountdownBar({
  expiresAtMs,
  totalMs,
  onExpire,
}: {
  expiresAtMs: number;
  totalMs: number;
  onExpire: () => void;
}) {
  const safeTotal = Math.max(1000, totalMs);
  const progressAnim = useRef(
    new Animated.Value(
      Math.max(0, Math.min(1, (expiresAtMs - Date.now()) / safeTotal))
    )
  ).current;
  const [secondsLeft, setSecondsLeft] = useState(() =>
    Math.max(0, Math.ceil((expiresAtMs - Date.now()) / 1000))
  );
  const onExpireRef = useRef(onExpire);
  onExpireRef.current = onExpire;
  const firedRef = useRef(false);

  useEffect(() => {
    firedRef.current = false;
    const remaining = Math.max(0, expiresAtMs - Date.now());
    progressAnim.setValue(Math.max(0, Math.min(1, remaining / safeTotal)));

    if (remaining <= 0) {
      setSecondsLeft(0);
      if (!firedRef.current) {
        firedRef.current = true;
        onExpireRef.current();
      }
      return;
    }

    const anim = Animated.timing(progressAnim, {
      toValue: 0,
      duration: remaining,
      easing: Easing.linear,
      useNativeDriver: false,
    });
    anim.start();

    const interval = setInterval(() => {
      const rem = expiresAtMs - Date.now();
      setSecondsLeft(Math.max(0, Math.ceil(rem / 1000)));
      if (rem <= 0) {
        clearInterval(interval);
        if (!firedRef.current) {
          firedRef.current = true;
          onExpireRef.current();
        }
      }
    }, 250);

    return () => {
      anim.stop();
      clearInterval(interval);
    };
  }, [expiresAtMs, safeTotal, progressAnim]);

  const ratio = Math.max(0, Math.min(1, (secondsLeft * 1000) / safeTotal));
  const barColor =
    ratio > 0.45 ? "#059669" : ratio > 0.25 ? "#D97706" : "#DC2626";

  const widthInterpolate = progressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ["0%", "100%"],
  });

  return (
    <View className="mb-3">
      <View className="flex-row items-center justify-between mb-1">
        <View className="flex-row items-center gap-1">
          <Clock size={11} color={barColor} strokeWidth={2.3} />
          <Text
            style={{ color: barColor }}
            className="font-semibold text-[11px]"
          >
            {secondsLeft > 0 ? `Expires in ${secondsLeft}s` : "Expired"}
          </Text>
        </View>
        <Text className="font-sans text-[10px] text-slate-secondary">
          Tap accept to lock this rider
        </Text>
      </View>
      <View style={styles.bidProgressTrack}>
        <Animated.View
          style={[
            styles.bidProgressFill,
            { width: widthInterpolate, backgroundColor: barColor },
          ]}
        />
      </View>
    </View>
  );
}

export default function BiddingScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id, trackingCode: paramTrackingCode } = useLocalSearchParams<{
    id: string | string[];
    trackingCode?: string | string[];
  }>();
  const deliveryId = Array.isArray(id) ? id[0] : id;
  const trackingParam = Array.isArray(paramTrackingCode)
    ? paramTrackingCode[0]
    : paramTrackingCode;

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const [delivery, setDelivery] = useState<DeliverySummary | null>(null);
  const [bids, setBids] = useState<ActiveBid[]>([]);
  const bidsRef = useRef<ActiveBid[]>([]);
  useEffect(() => {
    bidsRef.current = bids;
  }, [bids]);

  const [hadExpiredBid, setHadExpiredBid] = useState(false);
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [sheetHeight, setSheetHeight] = useState(290);
  const [pickupVehicleClass, setPickupVehicleClass] =
    useState<VehicleClass>("BIKE");
  const [nearbyCouriers, setNearbyCouriers] = useState<NearbyCourierMarker[]>(
    []
  );

  const loadDelivery = useCallback(async () => {
    if (!deliveryId) return;

    const { data, error } = await supabase
      .from("deliveries")
      .select(
        "id, status, tracking_code, delivery_mode, distance_km, sender_offer_fee, pickup_address, dropoff_address, pickup_location, dropoff_location, vehicle_class_requested"
      )
      .eq("id", deliveryId)
      .maybeSingle();

    if (!mountedRef.current || error || !data) {
      if (__DEV__ && error) {
        console.warn("[BIDDING] hydrate error:", error.message);
      }
      return;
    }

    const status = String(data.status ?? "FAIRBAND_OPEN");
    if (ACTIVE_TRACKING_STATUSES.includes(status)) {
      if (navigatedToTrackRef.current) return;
      navigatedToTrackRef.current = true;
      router.replace({
        pathname: "/(sender)/track/[id]",
        params: {
          id: deliveryId,
          trackingCode: String(data.tracking_code ?? trackingParam ?? ""),
        },
      });
      return;
    }

    if (status === "CANCELLED") {
      toast.warning(
        "Request cancelled",
        "This delivery request is already closed."
      );
      router.replace("/(sender)/home");
      return;
    }

    if (status === "DELIVERED") {
      router.replace("/(sender)/home");
      return;
    }

    const rawVehicleClass = data.vehicle_class_requested
      ? String(data.vehicle_class_requested)
      : "";
    if (
      rawVehicleClass === "BIKE" ||
      rawVehicleClass === "MINI_VAN" ||
      rawVehicleClass === "TRUCK"
    ) {
      setPickupVehicleClass(rawVehicleClass);
    }

    setDelivery({
      trackingCode: data.tracking_code
        ? String(data.tracking_code)
        : trackingParam,
      deliveryMode: data.delivery_mode
        ? String(data.delivery_mode)
        : undefined,
      distanceKm:
        data.distance_km !== null && data.distance_km !== undefined
          ? Number(data.distance_km)
          : undefined,
      senderOfferFee:
        data.sender_offer_fee !== null && data.sender_offer_fee !== undefined
          ? Number(data.sender_offer_fee)
          : undefined,
      pickupAddress: data.pickup_address
        ? String(data.pickup_address)
        : undefined,
      dropoffAddress: data.dropoff_address
        ? String(data.dropoff_address)
        : undefined,
      pickup: parseLocation(data.pickup_location),
      dropoff: parseLocation(data.dropoff_location),
    });
  }, [deliveryId, trackingParam, router]);

  const navigatedToTrackRef = useRef(false);
  const trackingCodeRef = useRef<string | undefined>(trackingParam);

  useEffect(() => {
    trackingCodeRef.current = delivery?.trackingCode ?? trackingParam;
  }, [delivery?.trackingCode, trackingParam]);

  // Reset navigation lock and stale state when reusing screen for a new delivery
  useEffect(() => {
    navigatedToTrackRef.current = false;
    setBids([]);
    setHadExpiredBid(false);
    setNearbyCouriers([]);
    setAcceptingId(null);
  }, [deliveryId]);

  useEffect(() => {
    void loadDelivery();
  }, [loadDelivery]);

  // Safety net: keep checking delivery status while focused & foregrounded
  useFocusEffect(
    useCallback(() => {
      if (!deliveryId) return;
      navigatedToTrackRef.current = false;
      void loadDelivery();

      let appActive =
        AppState.currentState !== "background" &&
        AppState.currentState !== "inactive";

      const poll = setInterval(() => {
        if (appActive && !navigatedToTrackRef.current) {
          void loadDelivery();
        }
      }, 3500);

      const sub = AppState.addEventListener("change", (nextState) => {
        appActive = nextState === "active";
        if (appActive && !navigatedToTrackRef.current) {
          void loadDelivery();
        }
      });

      return () => {
        clearInterval(poll);
        sub.remove();
      };
    }, [deliveryId, loadDelivery])
  );

  const pickupLat = delivery?.pickup?.lat;
  const pickupLng = delivery?.pickup?.lng;

  // Poll anonymized nearby online couriers while waiting for offers
  useEffect(() => {
    if (
      typeof pickupLat !== "number" ||
      typeof pickupLng !== "number" ||
      !Number.isFinite(pickupLat) ||
      !Number.isFinite(pickupLng)
    ) {
      return;
    }

    let active = true;
    let inFlight = false;
    let appActive =
      AppState.currentState !== "background" &&
      AppState.currentState !== "inactive";
    const cityCode = inferCityCode({ lat: pickupLat, lng: pickupLng });

    const fetchNearby = async () => {
      if (!active || !appActive || inFlight) return;
      inFlight = true;
      try {
        const res = await api.get("/geo/nearby", {
          params: {
            cityCode,
            vehicleClass: pickupVehicleClass,
            lat: pickupLat,
            lng: pickupLng,
            radiusMeters: 6000,
            ...(pickupVehicleClass === "BIKE"
              ? { includePedalBicycles: "true", includeEBikes: "true" }
              : {}),
          },
        });
        if (!active) return;

        const rows = res?.data?.data;
        if (!Array.isArray(rows)) return;

        const parsed: NearbyCourierMarker[] = [];
        for (const row of rows.slice(0, 15)) {
          const item = row as {
            riderProfileId?: unknown;
            lat?: unknown;
            lng?: unknown;
            vehicleClass?: unknown;
            bikeType?: unknown;
          };
          const latNum = Number(item?.lat);
          const lngNum = Number(item?.lng);
          const riderProfileId = String(item?.riderProfileId ?? "");
          if (
            !riderProfileId ||
            !Number.isFinite(latNum) ||
            !Number.isFinite(lngNum)
          ) {
            continue;
          }
          const vehicleClass: VehicleClass =
            item.vehicleClass === "BIKE" ||
            item.vehicleClass === "MINI_VAN" ||
            item.vehicleClass === "TRUCK"
              ? item.vehicleClass
              : pickupVehicleClass;
          const bikeType: BikeType | null =
            item.bikeType === "BICYCLE" || item.bikeType === "MOTORCYCLE"
              ? item.bikeType
              : null;

          parsed.push({
            riderProfileId,
            lat: latNum,
            lng: lngNum,
            vehicleClass,
            bikeType,
          });
        }
        setNearbyCouriers(parsed);
      } catch {
        // Keep bidding usable if radar polling hits a transient error
      } finally {
        inFlight = false;
      }
    };

    void fetchNearby();
    const interval = setInterval(() => void fetchNearby(), 7000);
    const sub = AppState.addEventListener("change", (nextState) => {
      appActive = nextState === "active";
      if (appActive) {
        void fetchNearby();
      }
    });

    return () => {
      active = false;
      clearInterval(interval);
      sub.remove();
    };
  }, [pickupLat, pickupLng, pickupVehicleClass]);

  // Listen for live incoming rider offers, direct accepts & reconnect sync
  useEffect(() => {
    if (!deliveryId) return;
    let active = true;
    let socketRef: Awaited<ReturnType<typeof getSocket>> | null = null;

    const joinRoom = () => {
      if (socketRef && active) {
        socketRef.emit("delivery:room:join", deliveryId);
        void loadDelivery();
      }
    };

    const onBidReceived = (payload: IncomingBidPayload) => {
      if (!active || payload.deliveryId !== deliveryId) return;

      const enriched: ActiveBid = {
        ...normalizeBid(payload),
        receivedAtMs: Date.now(),
      };
      if (enriched.expiresAtMs <= Date.now()) return;

      if (payload.senderOfferFee !== undefined) {
        setDelivery((prev) => ({
          ...prev,
          senderOfferFee: prev?.senderOfferFee ?? payload.senderOfferFee,
        }));
      }

      setHadExpiredBid(false);
      setBids((prev) =>
        sortBids([
          enriched,
          ...prev.filter(
            (b) => b.bidId !== payload.bidId && b.riderId !== payload.riderId
          ),
        ])
      );
    };

    const onAssigned = (payload: DeliveryAssignedPayload) => {
      if (!active || payload.deliveryId !== deliveryId) return;
      if (navigatedToTrackRef.current) return;
      navigatedToTrackRef.current = true;

      if (payload.acceptedVia === "DIRECT_ACCEPT") {
        toast.success(
          "Rider accepted your offer",
          `${payload.riderName ?? "A rider"} is heading to pickup.`
        );
      } else {
        toast.success("Rider assigned", "Your rider is on the way to pickup.");
      }

      router.replace({
        pathname: "/(sender)/track/[id]",
        params: {
          id: deliveryId,
          trackingCode: trackingCodeRef.current ?? "",
          ...(payload.pickupPin ? { pickupPin: payload.pickupPin } : {}),
          ...(payload.riderName ? { riderName: payload.riderName } : {}),
          ...(typeof payload.riderRating === "number" &&
          Number.isFinite(payload.riderRating)
            ? { riderRating: String(payload.riderRating) }
            : {}),
          ...(typeof payload.riderRatingCount === "number" &&
          Number.isFinite(payload.riderRatingCount)
            ? { riderRatingCount: String(payload.riderRatingCount) }
            : {}),
          ...(payload.vehicleClass
            ? { vehicleClass: payload.vehicleClass }
            : {}),
          ...(payload.bikeType ? { bikeType: payload.bikeType } : {}),
          ...(payload.plateNumber ? { plateNumber: payload.plateNumber } : {}),
          ...(payload.fleetTag ? { fleetTag: payload.fleetTag } : {}),
          ...(payload.initialRiderLocation &&
          Number.isFinite(payload.initialRiderLocation.lat) &&
          Number.isFinite(payload.initialRiderLocation.lng)
            ? {
                initialRiderLat: String(payload.initialRiderLocation.lat),
                initialRiderLng: String(payload.initialRiderLocation.lng),
                ...(typeof payload.initialRiderLocation.heading === "number" &&
                Number.isFinite(payload.initialRiderLocation.heading)
                  ? {
                      initialRiderHeading: String(
                        payload.initialRiderLocation.heading
                      ),
                    }
                  : {}),
              }
            : {}),
        },
      });
    };

    const onStatusChanged = (payload: {
      deliveryId: string;
      status: string;
    }) => {
      if (!active || payload.deliveryId !== deliveryId) return;
      if (ACTIVE_TRACKING_STATUSES.includes(payload.status)) {
        if (navigatedToTrackRef.current) return;
        navigatedToTrackRef.current = true;
        router.replace({
          pathname: "/(sender)/track/[id]",
          params: {
            id: deliveryId,
            trackingCode: trackingCodeRef.current ?? "",
          },
        });
      } else if (payload.status === "CANCELLED") {
        toast.warning("Request cancelled", "This delivery request is closed.");
        router.replace("/(sender)/home");
      } else if (payload.status === "DELIVERED") {
        router.replace("/(sender)/home");
      }
    };

    const onCancelled = (payload: { deliveryId: string }) => {
      if (!active || payload.deliveryId !== deliveryId) return;
      toast.warning("Request cancelled", "This delivery request is closed.");
      router.replace("/(sender)/home");
    };

    const connect = async () => {
      const socket = await getSocket();
      if (!active) return;
      socketRef = socket;

      joinRoom();
      socket.off("connect", joinRoom);
      socket.on("connect", joinRoom);
      socket.off("delivery:bid:received", onBidReceived);
      socket.on("delivery:bid:received", onBidReceived);
      socket.off("delivery:assigned", onAssigned);
      socket.on("delivery:assigned", onAssigned);
      socket.off("delivery:status_changed", onStatusChanged);
      socket.on("delivery:status_changed", onStatusChanged);
      socket.off("delivery:cancelled", onCancelled);
      socket.on("delivery:cancelled", onCancelled);
    };

    void connect();
    return () => {
      active = false;
      if (socketRef) {
        socketRef.off("connect", joinRoom);
        socketRef.off("delivery:bid:received", onBidReceived);
        socketRef.off("delivery:assigned", onAssigned);
        socketRef.off("delivery:status_changed", onStatusChanged);
        socketRef.off("delivery:cancelled", onCancelled);
      }
    };
  }, [deliveryId, loadDelivery, router]);

  const handleExpireBid = useCallback((bidId: string) => {
    if (!bidsRef.current.some((b) => b.bidId === bidId)) return;
    setHadExpiredBid(true);
    setBids((prev) => prev.filter((b) => b.bidId !== bidId));
  }, []);

  const handleAccept = async (bidId: string) => {
    if (!deliveryId || cancelling || acceptingId !== null) return;
    const acceptedBid = bidsRef.current.find((b) => b.bidId === bidId);
    setAcceptingId(bidId);
    try {
      const res = await api.post(
        `/dispatch/deliveries/${deliveryId}/bids/${bidId}/accept`,
        {},
        {
          headers: {
            "Idempotency-Key": `accept-${deliveryId}-${bidId}`,
          },
        }
      );
      const accepted = res.data.data;
      if (navigatedToTrackRef.current) return;
      navigatedToTrackRef.current = true;
      toast.success("Rider assigned", "Your rider is on the way to pickup.");
      router.replace({
        pathname: "/(sender)/track/[id]",
        params: {
          id: deliveryId,
          trackingCode:
            trackingParam ?? delivery?.trackingCode ?? accepted?.tracking_code,
          pickupPin: accepted?.pickup_pin,
          ...(acceptedBid?.riderName ? { riderName: acceptedBid.riderName } : {}),
          ...(typeof acceptedBid?.riderRating === "number" &&
          Number.isFinite(acceptedBid.riderRating)
            ? { riderRating: String(acceptedBid.riderRating) }
            : {}),
          ...(typeof acceptedBid?.riderRatingCount === "number" &&
          Number.isFinite(acceptedBid.riderRatingCount)
            ? { riderRatingCount: String(acceptedBid.riderRatingCount) }
            : {}),
          ...(acceptedBid?.vehicleClass
            ? { vehicleClass: acceptedBid.vehicleClass }
            : {}),
          ...(acceptedBid?.bikeType ? { bikeType: acceptedBid.bikeType } : {}),
          ...(acceptedBid?.plateNumber
            ? { plateNumber: acceptedBid.plateNumber }
            : {}),
          ...(acceptedBid?.fleetTag ? { fleetTag: acceptedBid.fleetTag } : {}),
        },
      });
    } catch (err: unknown) {
      if (navigatedToTrackRef.current) return;
      const errRes = (
        err as {
          response?: {
            status?: number;
            data?: { code?: string; error?: { code?: string } };
          };
        }
      )?.response;
      const status = errRes?.status;
      const code = errRes?.data?.code || errRes?.data?.error?.code;

      if (
        status === 410 ||
        code === "BID_EXPIRED" ||
        code === "BID_UNAVAILABLE"
      ) {
        setHadExpiredBid(true);
        setBids((prev) => prev.filter((b) => b.bidId !== bidId));
      } else if (status === 409 && code === "ALREADY_ASSIGNED") {
        toast.info(
          "Rider already assigned",
          "Opening live tracking for your delivery."
        );
        void loadDelivery();
        return;
      } else if (status === 409 || !status || status >= 500) {
        // Assignment may have committed before an error/timeout — re-sync immediately
        void loadDelivery();
      }

      if (__DEV__) {
        console.warn("[BIDDING] accept error:", { status, code, err });
      }

      toast.error(
        "Offer unavailable",
        extractErrorMessage(err, "Could not accept this offer.")
      );
    } finally {
      setAcceptingId(null);
    }
  };

  const handleCancelRequest = async () => {
    if (!deliveryId || acceptingId !== null || cancelling) return;
    const result = await confirmAction({
      title: "Cancel this request?",
      message:
        "We'll stop broadcasting this order and notify any riders who sent an offer.",
      confirmLabel: "Cancel request",
      cancelLabel: "Keep searching",
      tone: "danger",
      choices: CANCEL_REASONS,
    });
    if (!result.confirmed) return;

    setCancelling(true);
    try {
      await api.post(
        `/dispatch/deliveries/${deliveryId}/cancel`,
        { reason: result.choice },
        {
          headers: {
            "Idempotency-Key": `cancel-${deliveryId}`,
          },
        }
      );
      toast.info("Request cancelled", "Your delivery request has been closed.");
      router.replace("/(sender)/home");
    } catch (err: unknown) {
      toast.error(
        "Could not cancel",
        extractErrorMessage(err, "Could not cancel request.")
      );
    } finally {
      setCancelling(false);
    }
  };

  const displayTrackingCode = delivery?.trackingCode ?? trackingParam;

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="dark-content" />

      <LiveMap
        theme="light"
        fullBleed
        activeLeg="pickup"
        pickup={delivery?.pickup}
        dropoff={delivery?.dropoff}
        nearbyCouriers={nearbyCouriers}
        edgeTopInset={insets.top + 64}
        edgeBottomInset={sheetHeight}
        showRecenter
      />

      {/* Floating Top Bar */}
      <View
        style={[
          styles.topHud,
          { top: Math.max(insets.top, 14) + 8 },
        ]}
      >
        <Pressable
          onPress={() => router.replace("/(sender)/home")}
          style={styles.hudCircle}
          accessibilityLabel="Back to home"
        >
          <ArrowLeft size={19} color="#0B0F19" strokeWidth={2.2} />
        </Pressable>

        <View style={styles.statusPill}>
          <PulsingDot />
          <Text style={styles.statusPillText} numberOfLines={1}>
            {bids.length > 0
              ? `${bids.length} ${bids.length === 1 ? "offer" : "offers"} live`
              : displayTrackingCode
                ? `Searching · ${displayTrackingCode}`
                : "Searching nearby"}
          </Text>
        </View>

        <View style={{ width: 42 }} />
      </View>

      {/* Bottom Sheet */}
      <View
        onLayout={(e) => {
          const measured = Math.round(e.nativeEvent.layout.height);
          if (measured > 0 && Math.abs(measured - sheetHeight) > 4) {
            setSheetHeight(measured);
          }
        }}
        style={[
          styles.bottomSheet,
          { paddingBottom: Math.max(insets.bottom, 16) + 8 },
        ]}
      >
        <View style={styles.sheetHandle} />

        <View className="flex-row items-center justify-between mb-2">
          <View className="flex-1 pr-3">
            <Text className="font-bold text-xl tracking-tight text-obsidian">
              {bids.length === 0
                ? "Finding a nearby rider"
                : bids.length === 1
                  ? "1 rider sent an offer"
                  : `${bids.length} riders sent offers`}
            </Text>
            <Text className="font-sans text-xs text-slate-secondary mt-0.5">
              {bids.length === 0
                ? hadExpiredBid
                  ? "Previous offer expired · still contacting riders nearby"
                  : "Broadcasting to verified couriers around your pickup point"
                : "Review price, rating, and ETA before the timer runs out"}
            </Text>
          </View>
          {delivery?.senderOfferFee !== undefined ? (
            <View className="px-3 py-1.5 rounded-xl bg-surface-subtle border border-surface-border items-end">
              <Text className="font-sans text-[10px] text-slate-secondary">
                Your offer
              </Text>
              <Text className="font-bold text-sm text-obsidian">
                {formatNaira(delivery.senderOfferFee)}
              </Text>
            </View>
          ) : null}
        </View>

        <View className="mb-4">
          <SearchingScanBar />
        </View>

        {delivery?.pickupAddress || delivery?.dropoffAddress ? (
          <View className="px-3.5 py-2.5 rounded-2xl bg-surface-subtle border border-surface-border mb-4 gap-2">
            {delivery.pickupAddress ? (
              <View className="flex-row items-center gap-2.5">
                <View className="w-2.5 h-2.5 rounded-full bg-emerald-brand" />
                <Text
                  numberOfLines={1}
                  className="font-medium text-xs text-obsidian flex-1"
                >
                  {delivery.pickupAddress}
                </Text>
                {delivery.distanceKm ? (
                  <Text className="font-medium text-[11px] text-slate-secondary">
                    {delivery.distanceKm} km
                  </Text>
                ) : null}
              </View>
            ) : null}
            {delivery.dropoffAddress ? (
              <View className="flex-row items-center gap-2.5">
                <View className="w-2.5 h-2.5 rounded-[2px] bg-obsidian" />
                <Text
                  numberOfLines={1}
                  className="font-sans text-xs text-slate-secondary flex-1"
                >
                  {delivery.dropoffAddress}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}

        {bids.length > 0 ? (
          <View className="gap-2.5">
            <ScrollView
              showsVerticalScrollIndicator={false}
              style={{ maxHeight: 270 }}
              contentContainerStyle={{ gap: 10, paddingBottom: 4 }}
            >
              {bids.map((bid) => {
                const baseOffer =
                  delivery?.senderOfferFee ?? bid.senderOfferFee ?? undefined;
                const delta =
                  baseOffer !== undefined
                    ? Math.round(bid.offeredFee - baseOffer)
                    : 0;
                const isCounterHigher = baseOffer !== undefined && delta > 0;
                const isCounterLower = baseOffer !== undefined && delta < 0;
                const isMatch = baseOffer !== undefined && delta === 0;
                const vehicleSummary = formatCourierVehicleSummary({
                  vehicleClass: bid.vehicleClass,
                  bikeType: bid.bikeType,
                  plateNumber: bid.plateNumber,
                  fleetTag: bid.fleetTag,
                });

                return (
                  <View
                    key={bid.bidId}
                    className="p-3.5 rounded-2xl border border-surface-border bg-surface"
                    style={styles.offerCardShadow}
                  >
                    <View className="flex-row items-center justify-between mb-2.5">
                      <View className="flex-row items-center gap-3 flex-1 pr-2">
                        <View className="w-10 h-10 rounded-full bg-obsidian items-center justify-center">
                          <Text className="font-bold text-xs text-white">
                            {getInitials(bid.riderName)}
                          </Text>
                        </View>
                        <View className="flex-1">
                          <Text
                            numberOfLines={1}
                            className="font-semibold text-sm text-obsidian"
                          >
                            {bid.riderName}
                          </Text>
                          <View className="flex-row items-center gap-1 mt-0.5">
                            <Star size={11} color="#0B0F19" fill="#0B0F19" />
                            <Text className="font-medium text-xs text-slate-secondary">
                              {bid.riderRating.toFixed(1)} · {bid.etaMinutes}{" "}
                              min away
                            </Text>
                          </View>
                          {vehicleSummary ? (
                            <Text
                              numberOfLines={1}
                              className="font-sans text-[11px] text-slate-secondary mt-0.5"
                            >
                              {vehicleSummary}
                              {bid.vehicleMakeModel && bid.bikeType !== "BICYCLE"
                                ? ` · ${bid.vehicleMakeModel}`
                                : ""}
                            </Text>
                          ) : null}
                        </View>
                      </View>

                      <View className="items-end">
                        <Text className="font-bold text-lg text-obsidian">
                          {formatNaira(bid.offeredFee)}
                        </Text>
                        {isMatch ? (
                          <View className="px-2 py-0.5 rounded-full bg-emerald-light">
                            <Text className="font-semibold text-[10px] text-emerald-dark">
                              Matches offer
                            </Text>
                          </View>
                        ) : isCounterHigher ? (
                          <View className="px-2 py-0.5 rounded-full bg-amber-100">
                            <Text className="font-semibold text-[10px] text-amber-800">
                              +{formatNaira(delta)} counter
                            </Text>
                          </View>
                        ) : isCounterLower ? (
                          <View className="px-2 py-0.5 rounded-full bg-emerald-light">
                            <Text className="font-semibold text-[10px] text-emerald-dark">
                              −{formatNaira(Math.abs(delta))} lower
                            </Text>
                          </View>
                        ) : null}
                      </View>
                    </View>

                    <OfferCountdownBar
                      expiresAtMs={bid.expiresAtMs}
                      totalMs={bid.totalMs}
                      onExpire={() => handleExpireBid(bid.bidId)}
                    />

                    <Button
                      label={`Accept ${formatNaira(bid.offeredFee)}`}
                      loading={acceptingId === bid.bidId}
                      disabled={acceptingId !== null || cancelling}
                      onPress={() => handleAccept(bid.bidId)}
                      className="h-11 rounded-xl"
                    />
                  </View>
                );
              })}
            </ScrollView>

            <Pressable
              disabled={cancelling || acceptingId !== null}
              onPress={handleCancelRequest}
              className="py-2 items-center justify-center"
            >
              <Text className="font-semibold text-xs text-red-600">
                {cancelling ? "Cancelling..." : "Cancel request"}
              </Text>
            </Pressable>
          </View>
        ) : (
          <Pressable
            disabled={cancelling || acceptingId !== null}
            onPress={handleCancelRequest}
            className="h-12 rounded-xl border border-red-200 bg-red-50 items-center justify-center"
          >
            <Text className="font-semibold text-sm text-red-600">
              {cancelling ? "Cancelling..." : "Cancel request"}
            </Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: "#EEF2F6",
  },
  topHud: {
    position: "absolute",
    left: 16,
    right: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  hudCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    alignItems: "center",
    justifyContent: "center",
    elevation: 5,
    shadowColor: "#0B0F19",
    shadowOpacity: 0.12,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
  },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    maxWidth: "70%",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    elevation: 5,
    shadowColor: "#0B0F19",
    shadowOpacity: 0.12,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
  },
  statusPillText: {
    color: "#0B0F19",
    fontSize: 13,
    fontWeight: "600",
  },
  pulseWrap: {
    width: 12,
    height: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  pulseRing: {
    position: "absolute",
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: "#059669",
  },
  pulseCore: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "#059669",
  },
  bottomSheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "#FFFFFF",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    borderColor: "#E2E8F0",
    paddingHorizontal: 20,
    paddingTop: 10,
    elevation: 18,
    shadowColor: "#0B0F19",
    shadowOpacity: 0.14,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: -4 },
  },
  sheetHandle: {
    alignSelf: "center",
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: "#CBD5E1",
    marginBottom: 14,
  },
  scanTrack: {
    width: "100%",
    height: 4,
    borderRadius: 999,
    backgroundColor: "#E2E8F0",
    overflow: "hidden",
  },
  scanSegment: {
    height: "100%",
    borderRadius: 999,
    backgroundColor: "#059669",
  },
  offerCardShadow: {
    elevation: 2,
    shadowColor: "#0B0F19",
    shadowOpacity: 0.05,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
  bidProgressTrack: {
    width: "100%",
    height: 5,
    borderRadius: 999,
    backgroundColor: "#E2E8F0",
    overflow: "hidden",
  },
  bidProgressFill: {
    height: "100%",
    borderRadius: 999,
  },
});