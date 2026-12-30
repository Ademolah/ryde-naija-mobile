import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Pressable,
  Share,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import {
  ArrowLeft,
  Clock,
  Navigation,
  Share2,
  ShieldCheck,
  Star,
} from "lucide-react-native";
import { api } from "@/lib/api";
import { formatCourierVehicleSummary } from "@/lib/auth-routing";
import { confirmAction, toast } from "@/lib/feedback";
import { getSocket } from "@/lib/socket";
import { supabase } from "@/lib/supabase";
import type { BikeType, VehicleClass } from "@/store/auth.store";
import { LiveMap, type Coordinate } from "@/components/LiveMap";
import { RateRiderModal } from "@/components/RateRiderModal";
import { SenderPaymentPinCard } from "@/components/SenderPaymentPinCard";
import { ChatActionButton } from "@/components/chat/ChatActionButton";
import { useDeliveryPaymentSocket } from "@/hooks/useDeliveryPaymentSocket";

type PaymentMethod = "WALLET" | "CARD" | "BANK_TRANSFER" | "POD_ESCROW";
type PaymentStatus =
  | "UNPAID"
  | "PENDING"
  | "PAID"
  | "REFUND_PENDING"
  | "REFUNDED"
  | "DISPUTED";

interface AssignedVehicleInfo {
  vehicleClass?: VehicleClass;
  bikeType?: BikeType | null;
  plateNumber?: string | null;
  fleetTag?: string | null;
}

const VALID_PAYMENT_METHODS = new Set<PaymentMethod>([
  "WALLET",
  "CARD",
  "BANK_TRANSFER",
  "POD_ESCROW",
]);
const VALID_PAYMENT_STATUSES = new Set<PaymentStatus>([
  "UNPAID",
  "PENDING",
  "PAID",
  "REFUND_PENDING",
  "REFUNDED",
  "DISPUTED",
]);
const VALID_VEHICLE_CLASSES = new Set<VehicleClass>([
  "BIKE",
  "MINI_VAN",
  "TRUCK",
]);

const STATUS_LABELS: Record<string, string> = {
  ASSIGNED: "Rider heading to pickup",
  RIDER_AT_PICKUP: "Rider arrived at pickup",
  PICKED_UP: "Package picked up",
  IN_TRANSIT: "On the way to drop-off",
  RIDER_AT_DROPOFF: "Rider arrived at destination",
  DELIVERED: "Delivered safely",
  CANCELLED: "Delivery cancelled",
};

const CANCEL_REASONS = [
  "Changed my mind",
  "Wrong pickup address",
  "Rider taking too long",
  "Found another rider",
];

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function parseOptionalNumber(value: string | undefined): number | null {
  if (!value || value.trim() === "") return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function parseAmount(value: unknown, fallback = 0): number {
  if (value === null || value === undefined || value === "") return fallback;
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? num : fallback;
}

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
  return fallback;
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

function haversineKm(a: Coordinate, b: Coordinate): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function estimateEtaMinutes(distanceKm: number, isBicycle: boolean): number {
  if (distanceKm <= 0.15) return 1;
  const speedKmh = isBicycle ? 14 : 22;
  return Math.max(2, Math.round((distanceKm / speedKmh) * 60));
}

function formatRatingBadge(
  rating: number | null,
  ratingCount: number | null
): string | null {
  if (ratingCount === 0) return "New";
  if (typeof rating === "number" && Number.isFinite(rating) && rating > 0) {
    return typeof ratingCount === "number" && ratingCount > 0
      ? `${rating.toFixed(1)} (${ratingCount})`
      : rating.toFixed(1);
  }
  return null;
}

export default function LiveTrackingScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const rawParams = useLocalSearchParams<{
    id: string | string[];
    trackingCode?: string | string[];
    pickupPin?: string | string[];
    riderName?: string | string[];
    riderRating?: string | string[];
    riderRatingCount?: string | string[];
    initialRiderLat?: string | string[];
    initialRiderLng?: string | string[];
    initialRiderHeading?: string | string[];
    vehicleClass?: string | string[];
    bikeType?: string | string[];
    plateNumber?: string | string[];
    fleetTag?: string | string[];
  }>();

  const deliveryId = firstParam(rawParams.id);
  const trackingParam = firstParam(rawParams.trackingCode);
  const pinParam = firstParam(rawParams.pickupPin);
  const riderNameParam = firstParam(rawParams.riderName);
  const riderRatingParam = parseOptionalNumber(firstParam(rawParams.riderRating));
  const riderRatingCountParam = parseOptionalNumber(
    firstParam(rawParams.riderRatingCount)
  );
  const initialCoordParam = toCoord(
    firstParam(rawParams.initialRiderLat),
    firstParam(rawParams.initialRiderLng)
  );
  const initialHeadingParam = parseOptionalNumber(
    firstParam(rawParams.initialRiderHeading)
  );
  const rawVehicleClass = firstParam(rawParams.vehicleClass);
  const rawBikeType = firstParam(rawParams.bikeType);
  const plateParam = firstParam(rawParams.plateNumber);
  const fleetTagParam = firstParam(rawParams.fleetTag);

  const mountedRef = useRef(true);
  const hasAutoPromptedRatingRef = useRef(false);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const [status, setStatus] = useState("ASSIGNED");
  const statusRef = useRef("ASSIGNED");
  const [trackingCode, setTrackingCode] = useState<string | undefined>(
    trackingParam
  );
  const [pickupPin, setPickupPin] = useState<string | undefined>(pinParam);
  const [dropoffPin, setDropoffPin] = useState<string | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("WALLET");
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>("UNPAID");
  const [isPod, setIsPod] = useState(false);
  const [podSettled, setPodSettled] = useState(false);
  const [podItemAmountNgn, setPodItemAmountNgn] = useState(0);
  const [deliveryFeeNgn, setDeliveryFeeNgn] = useState(0);
  const [paymentLoaded, setPaymentLoaded] = useState(false);

  const [riderName, setRiderName] = useState<string | undefined>(riderNameParam);
  const [riderRating, setRiderRating] = useState<number | null>(riderRatingParam);
  const [riderRatingCount, setRiderRatingCount] = useState<number | null>(
    riderRatingCountParam
  );
  const [canRate, setCanRate] = useState(false);
  const [submittedStars, setSubmittedStars] = useState<number | null>(null);
  const [rateModalOpen, setRateModalOpen] = useState(false);

  const [vehicleInfo, setVehicleInfo] = useState<AssignedVehicleInfo>(() => ({
    vehicleClass:
      rawVehicleClass && VALID_VEHICLE_CLASSES.has(rawVehicleClass as VehicleClass)
        ? (rawVehicleClass as VehicleClass)
        : undefined,
    bikeType:
      rawBikeType === "BICYCLE" || rawBikeType === "MOTORCYCLE"
        ? rawBikeType
        : null,
    plateNumber: plateParam ?? null,
    fleetTag: fleetTagParam ?? null,
  }));

  const [pickup, setPickup] = useState<Coordinate | undefined>(undefined);
  const [dropoff, setDropoff] = useState<Coordinate | undefined>(undefined);
  const [riderLocation, setRiderLocation] = useState<Coordinate | null>(
    initialCoordParam ?? null
  );
  const [heading, setHeading] = useState<number | undefined>(
    initialHeadingParam ?? undefined
  );
  const [cancelling, setCancelling] = useState(false);
  const [sheetHeight, setSheetHeight] = useState(210);

  const fetchRatingState = useCallback(
    async (opts?: { autoOpenIfEligible?: boolean }) => {
      if (!deliveryId) return;
      try {
        const res = await api.get(`/dispatch/deliveries/${deliveryId}/rating`);
        if (!mountedRef.current) return;
        const data = res?.data?.data as {
          canRate?: boolean;
          rating?: { stars?: number } | null;
          rider?: {
            fullName?: string;
            rating?: number;
            ratingCount?: number;
          } | null;
        } | null;

        if (!data) return;

        if (data.rider) {
          if (data.rider.fullName) setRiderName(data.rider.fullName);
          if (typeof data.rider.rating === "number") {
            setRiderRating(data.rider.rating);
          }
          if (typeof data.rider.ratingCount === "number") {
            setRiderRatingCount(data.rider.ratingCount);
          }
        }

        const existingStars =
          typeof data.rating?.stars === "number" ? data.rating.stars : null;
        setSubmittedStars(existingStars);

        const eligible = Boolean(data.canRate && !existingStars);
        setCanRate(eligible);

        if (
          eligible &&
          opts?.autoOpenIfEligible &&
          !hasAutoPromptedRatingRef.current
        ) {
          hasAutoPromptedRatingRef.current = true;
          setRateModalOpen(true);
        }
      } catch {
        // Keep tracking functional even if rating metadata request fails
      }
    },
    [deliveryId]
  );

  const loadDelivery = useCallback(async () => {
    if (!deliveryId) return;

    const { data, error } = await supabase
      .from("deliveries")
      .select(
        "status, tracking_code, pickup_pin, dropoff_pin, pickup_location, dropoff_location, payment_method, payment_status, is_pod, pod_settled, pod_item_amount, agreed_delivery_fee, sender_offer_fee, vehicle_class_requested"
      )
      .eq("id", deliveryId)
      .maybeSingle();

    if (!mountedRef.current || error || !data) return;

    const row = data as Record<string, unknown>;

    if (row.status) {
      const nextStatus = String(row.status);
      if (nextStatus === "FAIRBAND_OPEN") {
        router.replace({
          pathname: "/(sender)/bidding/[id]",
          params: {
            id: deliveryId,
            trackingCode: String(row.tracking_code ?? trackingParam ?? ""),
          },
        });
        return;
      }
      statusRef.current = nextStatus;
      setStatus(nextStatus);
      void fetchRatingState({
        autoOpenIfEligible: nextStatus === "DELIVERED",
      });
    }
    if (row.tracking_code) setTrackingCode(String(row.tracking_code));
    if (row.pickup_pin) setPickupPin(String(row.pickup_pin));

    const p = parseLocation(row.pickup_location);
    const d = parseLocation(row.dropoff_location);
    if (p) setPickup(p);
    if (d) setDropoff(d);

    const dbVehicleClass = row.vehicle_class_requested
      ? String(row.vehicle_class_requested)
      : undefined;
    if (
      dbVehicleClass &&
      VALID_VEHICLE_CLASSES.has(dbVehicleClass as VehicleClass)
    ) {
      setVehicleInfo((prev) => ({
        ...prev,
        vehicleClass: prev.vehicleClass ?? (dbVehicleClass as VehicleClass),
      }));
    }

    const rawMethod = String(
      row.payment_method ?? "WALLET"
    ).toUpperCase() as PaymentMethod;
    const rawPayStatus = String(
      row.payment_status ?? "UNPAID"
    ).toUpperCase() as PaymentStatus;
    const nextMethod = VALID_PAYMENT_METHODS.has(rawMethod)
      ? rawMethod
      : "WALLET";
    const nextPayStatus = VALID_PAYMENT_STATUSES.has(rawPayStatus)
      ? rawPayStatus
      : "UNPAID";
    const nextIsPod = Boolean(row.is_pod);
    const nextPodSettled = Boolean(row.pod_settled);

    setPaymentMethod(nextMethod);
    setPaymentStatus(nextPayStatus);
    setIsPod(nextIsPod);
    setPodSettled(nextPodSettled);
    setPodItemAmountNgn(parseAmount(row.pod_item_amount, 0));
    setDeliveryFeeNgn(
      parseAmount(row.agreed_delivery_fee ?? row.sender_offer_fee, 0)
    );

    const nextIsPaid =
      nextPayStatus === "PAID" || (nextIsPod && nextPodSettled);

    setDropoffPin(
      nextIsPaid && row.dropoff_pin ? String(row.dropoff_pin) : null
    );
    setPaymentLoaded(true);
  }, [deliveryId, trackingParam, router, fetchRatingState]);

  useEffect(() => {
    void loadDelivery();
  }, [loadDelivery]);

  const isPodRef = useRef(false);
  useEffect(() => {
    isPodRef.current = isPod;
  }, [isPod]);

  const handlePaymentConfirmed = useCallback(() => {
    setPaymentStatus("PAID");
    if (isPodRef.current) setPodSettled(true);
    void loadDelivery();
  }, [loadDelivery]);

  const handleEscrowSettled = useCallback(() => {
    setPodSettled(true);
    setPaymentStatus("PAID");
  }, []);

  const handleDropoffPinReady = useCallback(
    ({ dropoffPin: pin }: { dropoffPin?: string | null }) => {
      setPaymentStatus("PAID");
      setPodSettled(true);
      setDropoffPin(pin ?? null);
      if (pin) {
        toast.success("Drop-off PIN ready", "Share it with your recipient.");
      }
    },
    []
  );

  const handlePaymentUpdated = useCallback(
    ({ status: updatedStatus }: { status: string }) => {
      if (updatedStatus === "UNDERPAID") void loadDelivery();
    },
    [loadDelivery]
  );

  const handleRefundUpdated = useCallback(
    ({ status: refundStatus }: { status: string }) => {
      if (refundStatus === "PROCESSED") setPaymentStatus("REFUNDED");
    },
    []
  );

  const handlePaymentStateChanged = useCallback(() => {
    void loadDelivery();
  }, [loadDelivery]);

  useDeliveryPaymentSocket({
    deliveryId,
    onPaymentConfirmed: handlePaymentConfirmed,
    onEscrowSettled: handleEscrowSettled,
    onDropoffPinReady: handleDropoffPinReady,
    onPaymentUpdated: handlePaymentUpdated,
    onRefundUpdated: handleRefundUpdated,
  });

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

    const onAssigned = (payload: {
      deliveryId: string;
      riderName?: string;
      riderRating?: number;
      riderRatingCount?: number;
      vehicleClass?: VehicleClass;
      bikeType?: BikeType | null;
      plateNumber?: string | null;
      fleetTag?: string | null;
      initialRiderLocation?: {
        lat: number;
        lng: number;
        heading?: number;
      } | null;
    }) => {
      if (!active || payload.deliveryId !== deliveryId) return;
      if (payload.riderName) setRiderName(payload.riderName);
      if (typeof payload.riderRating === "number") {
        setRiderRating(payload.riderRating);
      }
      if (typeof payload.riderRatingCount === "number") {
        setRiderRatingCount(payload.riderRatingCount);
      }
      if (payload.initialRiderLocation) {
        const seedCoord = toCoord(
          payload.initialRiderLocation.lat,
          payload.initialRiderLocation.lng
        );
        if (seedCoord) {
          setRiderLocation((prev) => prev ?? seedCoord);
        }
        if (typeof payload.initialRiderLocation.heading === "number") {
          setHeading((prev) =>
            prev !== undefined ? prev : payload.initialRiderLocation?.heading
          );
        }
      }
      setVehicleInfo((prev) => ({
        vehicleClass: payload.vehicleClass ?? prev.vehicleClass,
        bikeType:
          payload.bikeType !== undefined ? payload.bikeType : prev.bikeType,
        plateNumber:
          payload.plateNumber !== undefined
            ? payload.plateNumber
            : prev.plateNumber,
        fleetTag:
          payload.fleetTag !== undefined ? payload.fleetTag : prev.fleetTag,
      }));
    };

    const onTelemetry = (payload: {
      deliveryId: string;
      lat: number;
      lng: number;
      heading?: number;
    }) => {
      if (!active || payload.deliveryId !== deliveryId) return;
      setRiderLocation({ lat: payload.lat, lng: payload.lng });
      if (typeof payload.heading === "number") {
        setHeading(payload.heading);
      }
    };

    const onStatusChanged = (payload: {
      deliveryId: string;
      status: string;
    }) => {
      if (!active || payload.deliveryId !== deliveryId) return;
      const prevStatus = statusRef.current;
      statusRef.current = payload.status;
      setStatus(payload.status);

      if (payload.status !== prevStatus) {
        const label = STATUS_LABELS[payload.status];
        if (payload.status === "DELIVERED") {
          toast.success("Package delivered", "Your order arrived safely.");
          void fetchRatingState({ autoOpenIfEligible: true });
        } else if (payload.status === "CANCELLED") {
          toast.warning("Delivery cancelled", "This order is now closed.");
        } else if (label) {
          toast.info("Delivery update", label);
        }
      }
    };

    const connect = async () => {
      const socket = await getSocket();
      if (!active) return;
      socketRef = socket;

      joinRoom();
      socket.off("connect", joinRoom);
      socket.on("connect", joinRoom);
      socket.off("delivery:assigned", onAssigned);
      socket.on("delivery:assigned", onAssigned);
      socket.off("delivery:courier_telemetry", onTelemetry);
      socket.on("delivery:courier_telemetry", onTelemetry);
      socket.off("delivery:status_changed", onStatusChanged);
      socket.on("delivery:status_changed", onStatusChanged);
    };

    void connect();
    return () => {
      active = false;
      if (socketRef) {
        socketRef.off("connect", joinRoom);
        socketRef.off("delivery:assigned", onAssigned);
        socketRef.off("delivery:courier_telemetry", onTelemetry);
        socketRef.off("delivery:status_changed", onStatusChanged);
      }
    };
  }, [deliveryId, loadDelivery, fetchRatingState]);

  const isPaid = useMemo(() => {
    if (paymentStatus === "PAID") return true;
    return isPod && podSettled;
  }, [paymentStatus, isPod, podSettled]);

  const amountDueNgn = isPod
    ? podItemAmountNgn + deliveryFeeNgn
    : deliveryFeeNgn;

  const isBicycle =
    vehicleInfo.vehicleClass === "BIKE" && vehicleInfo.bikeType === "BICYCLE";

  const vehicleSummary = formatCourierVehicleSummary({
    vehicleClass: vehicleInfo.vehicleClass,
    bikeType: vehicleInfo.bikeType,
    plateNumber: vehicleInfo.plateNumber,
    fleetTag: vehicleInfo.fleetTag,
  });

  const ratingBadge = formatRatingBadge(riderRating, riderRatingCount);
  const isHeadingToPickup =
    status === "ASSIGNED" || status === "RIDER_AT_PICKUP";
  const target = isHeadingToPickup ? pickup : dropoff;
  const isTerminal = status === "DELIVERED" || status === "CANCELLED";

  const distanceKm =
    riderLocation && target ? haversineKm(riderLocation, target) : null;
  const etaMinutes =
    distanceKm !== null ? estimateEtaMinutes(distanceKm, isBicycle) : null;

  const handleShare = async () => {
    try {
      await Share.share({
        message: `Track my Senddly delivery (${trackingCode ?? deliveryId}) live in the app.`,
      });
    } catch {
      toast.error("Could not share", "Try again in a moment.");
    }
  };

  const handleCancel = async () => {
    if (!deliveryId) return;
    const result = await confirmAction({
      title: "Cancel this delivery?",
      message:
        "Your assigned rider will be notified immediately. Cancellation is only allowed before pickup.",
      confirmLabel: "Cancel delivery",
      cancelLabel: "Keep delivery",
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
      toast.info("Delivery cancelled", "We notified your assigned rider.");
      router.replace("/(sender)/home");
    } catch (err: unknown) {
      toast.error(
        "Could not cancel",
        extractErrorMessage(err, "Cancellation failed.")
      );
    } finally {
      setCancelling(false);
    }
  };

  return (
    <View className="flex-1 bg-surface">
      <StatusBar barStyle="dark-content" />

      <LiveMap
        theme="light"
        fullBleed
        activeLeg={isHeadingToPickup ? "pickup" : "dropoff"}
        pickup={pickup}
        dropoff={dropoff}
        riderLocation={riderLocation}
        riderHeading={heading}
        riderVehicleClass={vehicleInfo.vehicleClass}
        riderBikeType={vehicleInfo.bikeType}
        edgeTopInset={insets.top + 64}
        edgeBottomInset={sheetHeight}
        showRecenter
      />

      {/* Floating Top Controls */}
      <View
        style={[
          styles.topHud,
          { top: Math.max(insets.top, 14) + 6 },
        ]}
      >
        <Pressable
          onPress={() => router.replace("/(sender)/home")}
          className="w-11 h-11 rounded-full bg-surface border border-surface-border items-center justify-center"
          style={styles.hudShadow}
        >
          <ArrowLeft size={19} color="#0B0F19" strokeWidth={2.2} />
        </Pressable>

        {etaMinutes !== null && !isTerminal ? (
          <View
            className="flex-row items-center gap-2 px-4 h-11 rounded-full bg-obsidian"
            style={styles.hudShadow}
          >
            <Clock size={14} color="#FFFFFF" strokeWidth={2.2} />
            <Text className="font-bold text-sm text-surface">
              {etaMinutes} min away
            </Text>
          </View>
        ) : (
          <View />
        )}

        <Pressable
          onPress={handleShare}
          className="w-11 h-11 rounded-full bg-surface border border-surface-border items-center justify-center"
          style={styles.hudShadow}
        >
          <Share2 size={17} color="#0B0F19" strokeWidth={2.2} />
        </Pressable>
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
        <View className="w-10 h-1 rounded-full bg-surface-border self-center mb-4" />

        <View className="flex-row items-center justify-between mb-1">
          <Text className="font-medium text-xs uppercase tracking-wider text-slate-secondary">
            {trackingCode ? `Order ${trackingCode}` : "Live dispatch"}
          </Text>
          {distanceKm !== null && !isTerminal ? (
            <View className="flex-row items-center gap-1">
              <Navigation size={12} color="#059669" strokeWidth={2.2} />
              <Text className="font-semibold text-xs text-emerald-brand">
                {distanceKm.toFixed(1)} km
                {typeof heading === "number" ? " · Live GPS" : ""}
              </Text>
            </View>
          ) : null}
        </View>

        <View className="flex-row items-start justify-between gap-3">
          <View className="flex-1 min-w-0">
            <Text className="font-bold text-xl tracking-tight text-obsidian">
              {STATUS_LABELS[status] ?? "In progress"}
            </Text>

            {riderName || vehicleSummary || ratingBadge ? (
              <View className="flex-row items-center flex-wrap gap-x-1.5 mt-1">
                {riderName ? (
                  <Text className="font-medium text-xs text-obsidian">
                    {riderName}
                  </Text>
                ) : null}
                {ratingBadge ? (
                  <View className="flex-row items-center gap-0.5">
                    {riderRatingCount !== 0 ? (
                      <Star size={11} color="#0B0F19" fill="#0B0F19" />
                    ) : null}
                    <Text className="font-semibold text-xs text-slate-secondary">
                      {ratingBadge}
                    </Text>
                  </View>
                ) : null}
                {vehicleSummary ? (
                  <Text
                    numberOfLines={1}
                    className="font-sans text-xs text-slate-secondary"
                  >
                    · {vehicleSummary}
                  </Text>
                ) : null}
              </View>
            ) : null}
          </View>

          {deliveryId ? (
            <ChatActionButton
              deliveryId={deliveryId}
              role="SENDER"
              variant="light"
              label="Chat"
            />
          ) : null}
        </View>

        {isHeadingToPickup && !riderLocation ? (
          <Text className="font-sans text-xs text-slate-secondary mt-2">
            Connecting to your rider&apos;s live GPS location...
          </Text>
        ) : null}

        {pickupPin && isHeadingToPickup ? (
          <View className="mt-4 pt-4 border-t border-surface-border flex-row items-center justify-between">
            <View className="flex-row items-center gap-2">
              <ShieldCheck size={17} color="#059669" />
              <View>
                <Text className="font-semibold text-sm text-obsidian">
                  Pickup PIN
                </Text>
                <Text className="font-sans text-[11px] text-slate-secondary">
                  Share with your rider upon arrival
                </Text>
              </View>
            </View>
            <View className="px-3.5 py-1.5 rounded-xl bg-surface-subtle border border-surface-border">
              <Text className="font-bold text-xl tracking-[4px] text-obsidian">
                {pickupPin}
              </Text>
            </View>
          </View>
        ) : null}

        {deliveryId && paymentLoaded && !isTerminal ? (
          <View className="mt-4">
            <SenderPaymentPinCard
              deliveryId={deliveryId}
              trackingCode={trackingCode}
              amountDueNgn={amountDueNgn}
              isPaid={isPaid}
              isPod={isPod}
              paymentStatus={paymentStatus}
              dropoffPin={dropoffPin}
              onPaymentConfirmed={handlePaymentConfirmed}
              onPaymentStateChanged={handlePaymentStateChanged}
            />
          </View>
        ) : null}

        {status === "DELIVERED" && submittedStars !== null ? (
          <View className="mt-4 py-3 px-3.5 rounded-xl bg-surface-subtle border border-surface-border flex-row items-center justify-between">
            <Text className="font-medium text-xs text-slate-secondary">
              Your delivery rating
            </Text>
            <View className="flex-row items-center gap-1">
              <Star size={13} color="#0B0F19" fill="#0B0F19" />
              <Text className="font-bold text-xs text-obsidian">
                {submittedStars} / 5
              </Text>
            </View>
          </View>
        ) : null}

        {isHeadingToPickup ? (
          <Pressable
            disabled={cancelling}
            onPress={handleCancel}
            className="mt-4 h-11 rounded-xl border border-red-200 bg-red-50 items-center justify-center"
          >
            <Text className="font-semibold text-sm text-red-600">
              {cancelling ? "Cancelling..." : "Cancel delivery"}
            </Text>
          </Pressable>
        ) : null}

        {status === "DELIVERED" && canRate ? (
          <Pressable
            onPress={() => setRateModalOpen(true)}
            className="mt-4 h-11 rounded-xl bg-emerald-brand items-center justify-center"
          >
            <Text className="font-semibold text-sm text-surface">
              Rate your rider
            </Text>
          </Pressable>
        ) : null}

        {isTerminal ? (
          <Pressable
            onPress={() => router.replace("/(sender)/home")}
            className={`${status === "DELIVERED" && canRate ? "mt-2.5 border border-surface-border bg-surface-subtle" : "mt-4 bg-obsidian"} h-11 rounded-xl items-center justify-center`}
          >
            <Text
              className={`font-semibold text-sm ${status === "DELIVERED" && canRate ? "text-obsidian" : "text-surface"}`}
            >
              Back to home
            </Text>
          </Pressable>
        ) : null}
      </View>

      {deliveryId ? (
        <RateRiderModal
          visible={rateModalOpen}
          deliveryId={deliveryId}
          trackingCode={trackingCode}
          riderName={riderName}
          currentRating={riderRating}
          currentRatingCount={riderRatingCount}
          onClose={() => setRateModalOpen(false)}
          onSubmitted={(result) => {
            setRateModalOpen(false);
            setCanRate(false);
            setSubmittedStars(result.stars);
            setRiderRating(result.riderRating);
            setRiderRatingCount(result.riderRatingCount);
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  topHud: {
    position: "absolute",
    left: 20,
    right: 20,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  hudShadow: {
    elevation: 5,
    shadowColor: "#0B0F19",
    shadowOpacity: 0.12,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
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
    paddingHorizontal: 24,
    paddingTop: 12,
    elevation: 18,
    shadowColor: "#0B0F19",
    shadowOpacity: 0.14,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: -4 },
  },
});
