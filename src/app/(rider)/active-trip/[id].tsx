import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import * as Location from "expo-location";
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  ChevronRight,
  CreditCard,
  MapPin,
  Navigation,
  Phone,
  RefreshCw,
  ShieldCheck,
} from "lucide-react-native";
import { api } from "@/lib/api";
import { toast } from "@/lib/feedback";
import { getSocket } from "@/lib/socket";
import { supabase } from "@/lib/supabase";
import {
  useAuthStore,
  type BikeType,
  type VehicleClass,
  type VehicleFuelType,
} from "@/store/auth.store";
import { useActiveTripStore } from "@/store/active-trip.store";
import { Coordinate, LiveMap } from "@/components/LiveMap";
import {
  PaystackCheckoutModal,
  type PaymentConfirmedPayload,
} from "@/components/PaystackCheckoutModal";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { ChatActionButton } from "@/components/chat/ChatActionButton";

type TripStage = "pickup" | "in_transit" | "dropoff";
type CityCode = "LOS" | "ABV" | "PHC";
type PaymentMethod = "WALLET" | "CARD" | "BANK_TRANSFER" | "POD_ESCROW";
type PaymentStatus =
  | "UNPAID"
  | "PENDING"
  | "PAID"
  | "REFUND_PENDING"
  | "REFUNDED"
  | "DISPUTED";

interface DeliveryDetails {
  id: string;
  status: string;
  trackingCode?: string;
  cityCode: CityCode;
  vehicleClass: VehicleClass;
  pickup?: Coordinate;
  dropoff?: Coordinate;
  pickupAddress?: string;
  dropoffAddress?: string;
  senderName?: string;
  recipientName?: string;
  recipientPhone?: string;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  isPod: boolean;
  podSettled: boolean;
  podItemAmountNgn: number;
  deliveryFeeNgn: number;
  paidAmountNgn: number;
}

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const SIGNED_URL_EXPIRY_SECONDS = 60 * 60 * 24 * 7; // 7 days
const ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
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

const CITY_LABELS: Record<CityCode, string> = {
  LOS: "Lagos",
  ABV: "Abuja",
  PHC: "Port Harcourt",
};

function parseAmount(value: unknown, fallback = 0): number {
  if (value === null || value === undefined || value === "") return fallback;
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? num : fallback;
}

function getSenderInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "SD";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function formatNgn(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `₦${safe.toLocaleString("en-NG", {
    minimumFractionDigits: safe % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

function isPaymentComplete(d: DeliveryDetails | null): boolean {
  if (!d) return false;
  if (d.paymentStatus === "PAID") return true;
  return d.isPod && d.podSettled;
}

function getAmountDueNgn(d: DeliveryDetails | null): number {
  if (!d) return 0;
  return d.isPod ? d.podItemAmountNgn + d.deliveryFeeNgn : d.deliveryFeeNgn;
}

function getPaymentMethodLabel(d: DeliveryDetails): string {
  if (d.isPod || d.paymentMethod === "POD_ESCROW") return "Pay on Delivery";
  if (d.paymentMethod === "BANK_TRANSFER") return "Bank transfer";
  if (d.paymentMethod === "CARD") return "Card payment";
  return "Wallet (prepaid)";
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
  if (typeof err === "object" && err !== null && "message" in err) {
    return String((err as { message: unknown }).message);
  }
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

function distanceKmBetween(a: Coordinate, b: Coordinate): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const earthRadiusKm = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(a.lat)) *
      Math.cos(toRad(b.lat)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return earthRadiusKm * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function formatDistanceAndEta(distanceKm: number, isBicycle: boolean): string {
  const distanceLabel =
    distanceKm < 1
      ? `${Math.max(50, Math.round(distanceKm * 1000))} m`
      : `${distanceKm.toFixed(1)} km`;
  const speedKmh = isBicycle ? 14 : 22;
  const etaMinutes = Math.max(1, Math.round((distanceKm / speedKmh) * 60));
  return `${etaMinutes} min · ${distanceLabel}`;
}

function hasSpecificStreetAddress(address?: string): boolean {
  if (!address) return false;
  const trimmed = address.trim();
  if (trimmed.length < 5) return false;

  // Starts a segment with a house/plot/block/flat number (e.g. "93 Muritala...", ", 28 Agadez...", "Plot 14...")
  const hasHouseOrPlotNumber =
    /(?:^|,)\s*(?:(?:no\.?|number|plot|block|blk|flat|suite|apt|unit|house|hse)\.?\s*\d+[a-z0-9/-]*|\d+[a-z]?(?:\s*[-/]\s*\d+[a-z]?)?\s+[a-z])/i.test(
      trimmed
    );

  // Matches real street types without falsely matching "St." in "St. Dominic"
  const hasStreetKeyword =
    /\b(?:street|road|rd|way|avenue|ave|crescent|cres|close|drive|dr|lane|ln|boulevard|blvd|expressway|expwy)\b/i.test(
      trimmed
    ) || /\bst\.?(?:\s*,|\s*$)/i.test(trimmed);

  return hasHouseOrPlotNumber || hasStreetKeyword;
}

function formatNavigationAddress(address: string, cityCode: CityCode): string {
  const parts = [address.trim()];
  const lower = address.toLowerCase();
  const cityLabel = CITY_LABELS[cityCode];

  if (!lower.includes(cityLabel.toLowerCase())) {
    parts.push(cityLabel);
  }
  if (!lower.includes("nigeria")) {
    parts.push("Nigeria");
  }
  return parts.join(", ");
}

function mapRowToDetails(
  row: Record<string, unknown>,
  fallbackId: string,
  fallbackCity: CityCode,
  fallbackVehicle: VehicleClass,
  prev?: DeliveryDetails | null
): DeliveryDetails {
  const cityRaw = String(row.city_code ?? row.cityCode ?? prev?.cityCode ?? fallbackCity);
  const vehicleRaw = String(
    row.vehicle_class_requested ??
      row.vehicle_class ??
      row.vehicleClassRequested ??
      row.vehicleClass ??
      prev?.vehicleClass ??
      fallbackVehicle
  );

  const rawMethod = String(
    row.payment_method ?? row.paymentMethod ?? prev?.paymentMethod ?? "WALLET"
  ).toUpperCase() as PaymentMethod;
  const rawPayStatus = String(
    row.payment_status ?? row.paymentStatus ?? prev?.paymentStatus ?? "UNPAID"
  ).toUpperCase() as PaymentStatus;

  const isPod =
    row.is_pod !== undefined
      ? Boolean(row.is_pod)
      : row.isPod !== undefined
        ? Boolean(row.isPod)
        : (prev?.isPod ?? false);

  const podSettled =
    row.pod_settled !== undefined
      ? Boolean(row.pod_settled)
      : row.podSettled !== undefined
        ? Boolean(row.podSettled)
        : (prev?.podSettled ?? false);

  const podItemAmountNgn = parseAmount(
    row.pod_item_amount ?? row.podItemAmount,
    prev?.podItemAmountNgn ?? 0
  );

  const deliveryFeeNgn = parseAmount(
    row.agreed_delivery_fee ??
      row.agreedDeliveryFee ??
      row.sender_offer_fee ??
      row.senderOfferFee,
    prev?.deliveryFeeNgn ?? 0
  );

  const paidAmountKobo = parseAmount(row.paid_amount_kobo, -1);
  const paidAmountNgn =
    paidAmountKobo >= 0
      ? Number((paidAmountKobo / 100).toFixed(2))
      : (prev?.paidAmountNgn ?? 0);

  const pickup =
    parseLocation(row.pickup_location ?? row.pickupLocation) ??
    toCoord(row.pickup_lat ?? row.pickupLat, row.pickup_lng ?? row.pickupLng) ??
    prev?.pickup;
  const dropoff =
    parseLocation(row.dropoff_location ?? row.dropoffLocation) ??
    toCoord(
      row.dropoff_lat ?? row.dropoffLat,
      row.dropoff_lng ?? row.dropoffLng
    ) ??
    prev?.dropoff;

  return {
    id: String(row.id ?? fallbackId),
    status: String(row.status ?? prev?.status ?? "ASSIGNED"),
    trackingCode: (row.tracking_code ??
      row.trackingCode ??
      prev?.trackingCode) as string | undefined,
    cityCode: (["LOS", "ABV", "PHC"].includes(cityRaw)
      ? cityRaw
      : fallbackCity) as CityCode,
    vehicleClass: (["BIKE", "MINI_VAN", "TRUCK"].includes(vehicleRaw)
      ? vehicleRaw
      : fallbackVehicle) as VehicleClass,
    pickup,
    dropoff,
    pickupAddress: (row.pickup_address ??
      row.pickupAddress ??
      prev?.pickupAddress) as string | undefined,
    dropoffAddress: (row.dropoff_address ??
      row.dropoffAddress ??
      prev?.dropoffAddress) as string | undefined,
    senderName: (() => {
      const direct = row.sender_name ?? row.senderName;
      if (typeof direct === "string" && direct.trim()) return direct.trim();
      const nested = row.sender as { full_name?: unknown; name?: unknown } | undefined;
      const nestedName = nested?.full_name ?? nested?.name;
      if (typeof nestedName === "string" && nestedName.trim()) {
        return nestedName.trim();
      }
      return prev?.senderName;
    })(),
    recipientName: (row.recipient_name ??
      row.recipientName ??
      prev?.recipientName) as string | undefined,
    recipientPhone: (row.recipient_phone ??
      row.recipientPhone ??
      prev?.recipientPhone) as string | undefined,
    paymentMethod: VALID_PAYMENT_METHODS.has(rawMethod) ? rawMethod : "WALLET",
    paymentStatus: VALID_PAYMENT_STATUSES.has(rawPayStatus)
      ? rawPayStatus
      : "UNPAID",
    isPod,
    podSettled,
    podItemAmountNgn,
    deliveryFeeNgn,
    paidAmountNgn,
  };
}

export default function ActiveTripScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string | string[] }>();
  const deliveryId = Array.isArray(id) ? id[0] : id;

  const user = useAuthStore((s) => s.user);
  const preferredNavApp = useAuthStore(
    (s) => s.preferences?.preferredNavApp ?? "GOOGLE_MAPS"
  );
  const riderMeta = user as
    | (typeof user & {
        city_code?: CityCode;
        rider_profile?: { city_code?: CityCode; vehicle_class?: VehicleClass };
      })
    | null;
  const fallbackCity: CityCode =
    riderMeta?.city_code ?? riderMeta?.rider_profile?.city_code ?? "LOS";
  const fallbackVehicle: VehicleClass =
    user?.vehicle_class ?? riderMeta?.rider_profile?.vehicle_class ?? "BIKE";
  const bikeType: BikeType | null = user?.bike_type ?? null;
  const fuelType: VehicleFuelType | undefined = user?.vehicle_fuel_type;

  const upsertActiveTrip = useActiveTripStore((s) => s.upsertTrip);
  const updateActiveTripStatus = useActiveTripStore((s) => s.updateTripStatus);
  const removeActiveTrip = useActiveTripStore((s) => s.removeTrip);

  const [hydrating, setHydrating] = useState(true);
  const [stage, setStage] = useState<TripStage>("pickup");
  const [delivery, setDelivery] = useState<DeliveryDetails | null>(null);
  const deliveryRef = useRef<DeliveryDetails | null>(null);
  useEffect(() => {
    deliveryRef.current = delivery;
  }, [delivery]);

  const [riderLocation, setRiderLocation] = useState<Coordinate | null>(null);
  const [riderHeading, setRiderHeading] = useState<number>(0);
  const [sheetHeight, setSheetHeight] = useState(340);

  const [pin, setPin] = useState("");
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);

  const isBicycle =
    (delivery?.vehicleClass ?? fallbackVehicle) === "BIKE" &&
    bikeType === "BICYCLE";

  const paymentComplete = useMemo(
    () => isPaymentComplete(delivery),
    [delivery]
  );
  const amountDueNgn = useMemo(() => getAmountDueNgn(delivery), [delivery]);
  const isDisputed = delivery?.paymentStatus === "DISPUTED";
  const isTripOngoing =
    Boolean(delivery) &&
    !["DELIVERED", "CANCELLED"].includes(
      String(delivery?.status ?? "").toUpperCase()
    );
  const senderDisplayName = delivery?.senderName?.trim() || undefined;
  const showSenderBadge = isTripOngoing && Boolean(senderDisplayName);

  const fetchedSenderForRef = useRef<string | null>(null);
  const deliveryStatus = delivery?.status;

  useEffect(() => {
    if (!deliveryId || !deliveryStatus) return;
    const statusUpper = deliveryStatus.toUpperCase();
    if (statusUpper === "DELIVERED" || statusUpper === "CANCELLED") {
      fetchedSenderForRef.current = null;
      setDelivery((prev) =>
        prev?.senderName ? { ...prev, senderName: undefined } : prev
      );
      return;
    }
    if (fetchedSenderForRef.current === deliveryId) return;

    let active = true;
    let resolved = false;
    fetchedSenderForRef.current = deliveryId;

    api
      .get("/dispatch/deliveries/" + deliveryId + "/sender")
      .then((res) => {
        resolved = true;
        if (!active) return;
        const payload = res?.data?.data as
          | { senderName?: string | null; isOngoing?: boolean }
          | undefined;
        if (payload?.isOngoing === false) {
          setDelivery((prev) =>
            prev?.senderName ? { ...prev, senderName: undefined } : prev
          );
          return;
        }
        const cleanName =
          typeof payload?.senderName === "string" && payload.senderName.trim()
            ? payload.senderName.trim()
            : undefined;
        if (cleanName) {
          setDelivery((prev) =>
            prev ? { ...prev, senderName: cleanName } : prev
          );
        }
      })
      .catch(() => {
        if (fetchedSenderForRef.current === deliveryId) {
          fetchedSenderForRef.current = null;
        }
      });

    return () => {
      active = false;
      if (!resolved && fetchedSenderForRef.current === deliveryId) {
        fetchedSenderForRef.current = null;
      }
    };
  }, [deliveryId, deliveryStatus]);

  const refreshDeliveryFromDb = useCallback(async () => {
    if (!deliveryId) return null;
    const { data, error } = await supabase
      .from("deliveries")
      .select(
        "id, status, city_code, vehicle_class_requested, tracking_code, pickup_address, dropoff_address, pickup_location, dropoff_location, recipient_name, recipient_phone, payment_method, payment_status, is_pod, pod_settled, pod_item_amount, agreed_delivery_fee, sender_offer_fee, paid_amount_kobo"
      )
      .eq("id", deliveryId)
      .maybeSingle();

    if (error || !data) return null;

    const mapped = mapRowToDetails(
      data as Record<string, unknown>,
      deliveryId,
      fallbackCity,
      fallbackVehicle,
      deliveryRef.current
    );
    deliveryRef.current = mapped;
    setDelivery(mapped);
    upsertActiveTrip({
      id: mapped.id,
      trackingCode: mapped.trackingCode ?? null,
      status: mapped.status,
      pickupAddress: mapped.pickupAddress ?? null,
      dropoffAddress: mapped.dropoffAddress ?? null,
      recipientName: mapped.recipientName ?? null,
      deliveryFeeNgn: mapped.deliveryFeeNgn,
      updatedAt: new Date().toISOString(),
    });
    return mapped;
  }, [deliveryId, fallbackCity, fallbackVehicle, upsertActiveTrip]);

  useEffect(() => {
    let mounted = true;

    const loadDelivery = async () => {
      if (!deliveryId) {
        setHydrating(false);
        return;
      }

      try {
        const { data, error } = await supabase
          .from("deliveries")
          .select(
            "id, status, city_code, vehicle_class_requested, tracking_code, pickup_address, dropoff_address, pickup_location, dropoff_location, recipient_name, recipient_phone, payment_method, payment_status, is_pod, pod_settled, pod_item_amount, agreed_delivery_fee, sender_offer_fee, paid_amount_kobo"
          )
          .eq("id", deliveryId)
          .maybeSingle();

        if (!mounted) return;

        if (error) {
          if (__DEV__) {
            console.warn("[ACTIVE_TRIP] hydrate error:", error.message);
          }
          return;
        }

        if (data) {
          const details = mapRowToDetails(
            data as Record<string, unknown>,
            deliveryId,
            fallbackCity,
            fallbackVehicle
          );
          deliveryRef.current = details;
          setDelivery(details);

          if (details.status === "DELIVERED") {
            removeActiveTrip(details.id);
            router.replace("/(rider)/earnings");
            return;
          }
          if (details.status === "CANCELLED") {
            removeActiveTrip(details.id);
            toast.warning(
              "Order cancelled",
              "This delivery was cancelled by the sender."
            );
            router.replace("/(rider)/radar");
            return;
          }

          upsertActiveTrip({
            id: details.id,
            trackingCode: details.trackingCode ?? null,
            status: details.status,
            pickupAddress: details.pickupAddress ?? null,
            dropoffAddress: details.dropoffAddress ?? null,
            recipientName: details.recipientName ?? null,
            deliveryFeeNgn: details.deliveryFeeNgn,
            updatedAt: new Date().toISOString(),
          });

          if (
            details.status === "PICKED_UP" ||
            details.status === "IN_TRANSIT"
          ) {
            setStage("in_transit");
          } else if (details.status === "RIDER_AT_DROPOFF") {
            setStage("dropoff");
          } else {
            setStage("pickup");
          }
        }
      } catch (err) {
        if (__DEV__) {
          console.warn("[ACTIVE_TRIP] unexpected hydrate error:", err);
        }
      } finally {
        if (mounted) setHydrating(false);
      }
    };

    void loadDelivery();

    return () => {
      mounted = false;
    };
  }, [
    deliveryId,
    fallbackCity,
    fallbackVehicle,
    router,
    upsertActiveTrip,
    removeActiveTrip,
  ]);

  useEffect(() => {
    if (!deliveryId) return;
    let mounted = true;
    let socketRef: Awaited<ReturnType<typeof getSocket>> | null = null;

    const joinRoom = () => {
      if (socketRef && mounted) {
        socketRef.emit("delivery:room:join", deliveryId);
        void refreshDeliveryFromDb();
      }
    };

    const onCancelled = (payload: {
      deliveryId: string;
      trackingCode?: string;
      reason?: string | null;
    }) => {
      if (!mounted || payload.deliveryId !== deliveryId) return;
      removeActiveTrip(deliveryId);
      toast.warning(
        "Delivery cancelled",
        payload.reason
          ? `Sender cancelled: ${payload.reason}`
          : "The sender cancelled this delivery."
      );
      router.replace("/(rider)/radar");
    };

    const onPaymentConfirmed = (payload: {
      deliveryId: string;
      paymentStatus: string;
      amountNgn: number;
      channel: string | null;
      overpaidRefundQueued: boolean;
    }) => {
      if (!mounted || payload.deliveryId !== deliveryId) return;
      setDelivery((prev) =>
        prev
          ? {
              ...prev,
              paymentStatus: "PAID",
              podSettled: prev.isPod ? true : prev.podSettled,
              paidAmountNgn: payload.amountNgn,
            }
          : prev
      );
      toast.success(
        "Payment verified",
        `${formatNgn(payload.amountNgn)} confirmed via Paystack.`
      );
    };

    const onPaymentUpdated = (payload: {
      deliveryId: string;
      status: string;
      refundQueued?: boolean;
    }) => {
      if (!mounted || payload.deliveryId !== deliveryId) return;
      if (payload.status === "UNDERPAID") {
        toast.warning(
          "Underpayment detected",
          "Do not release the parcel. Automatic refund queued."
        );
      }
      void refreshDeliveryFromDb();
    };

    const onRefundUpdated = (payload: { deliveryId: string; status: string }) => {
      if (!mounted || payload.deliveryId !== deliveryId) return;
      if (payload.status === "PROCESSED") {
        setDelivery((prev) =>
          prev ? { ...prev, paymentStatus: "REFUNDED" } : prev
        );
      }
    };

    const attach = async () => {
      const socket = await getSocket();
      if (!mounted) return;
      socketRef = socket;
      joinRoom();
      socket.off("connect", joinRoom);
      socket.on("connect", joinRoom);
      socket.off("delivery:cancelled", onCancelled);
      socket.on("delivery:cancelled", onCancelled);
      socket.off("delivery:payment_confirmed", onPaymentConfirmed);
      socket.on("delivery:payment_confirmed", onPaymentConfirmed);
      socket.off("delivery:payment_updated", onPaymentUpdated);
      socket.on("delivery:payment_updated", onPaymentUpdated);
      socket.off("delivery:refund_updated", onRefundUpdated);
      socket.on("delivery:refund_updated", onRefundUpdated);
    };

    void attach();
    return () => {
      mounted = false;
      if (socketRef) {
        socketRef.off("connect", joinRoom);
        socketRef.off("delivery:cancelled", onCancelled);
        socketRef.off("delivery:payment_confirmed", onPaymentConfirmed);
        socketRef.off("delivery:payment_updated", onPaymentUpdated);
        socketRef.off("delivery:refund_updated", onRefundUpdated);
      }
    };
  }, [deliveryId, refreshDeliveryFromDb, removeActiveTrip, router]);

  // Stream rider GPS to local dark map and backend socket (with overlap guard)
  const cityCode = delivery?.cityCode ?? fallbackCity;
  const vehicleClass = delivery?.vehicleClass ?? fallbackVehicle;

  useEffect(() => {
    let mounted = true;
    let timer: ReturnType<typeof setInterval> | null = null;
    let gpsInFlight = false;

    const startTracking = async () => {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (!mounted || status !== "granted") return;

      const socket = await getSocket();
      if (!mounted) return;

      const emitLocation = async () => {
        if (!mounted || gpsInFlight) return;
        gpsInFlight = true;
        try {
          const loc = await Location.getCurrentPositionAsync({
            accuracy: Location.Accuracy.High,
          });
          if (!mounted) return;

          const coords: Coordinate = {
            lat: loc.coords.latitude,
            lng: loc.coords.longitude,
          };
          const validHeading =
            typeof loc.coords.heading === "number" &&
            Number.isFinite(loc.coords.heading) &&
            loc.coords.heading >= 0
              ? loc.coords.heading
              : undefined;

          setRiderLocation(coords);
          if (validHeading !== undefined) {
            setRiderHeading(validHeading);
          }

          socket.emit("courier:location:update", {
            cityCode,
            lat: coords.lat,
            lng: coords.lng,
            vehicleClass,
            ...(bikeType ? { bikeType } : {}),
            ...(fuelType ? { fuelType } : {}),
            ...(validHeading !== undefined ? { heading: validHeading } : {}),
            ...(deliveryId ? { activeDeliveryId: deliveryId } : {}),
          });
        } catch {
          // Ignore transient GPS read glitches during polling
        } finally {
          gpsInFlight = false;
        }
      };

      void emitLocation();
      if (mounted) {
        timer = setInterval(() => void emitLocation(), 4000);
      }
    };

    void startTracking();

    return () => {
      mounted = false;
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    };
  }, [cityCode, vehicleClass, bikeType, fuelType, deliveryId]);

  const etaPillText = useMemo(() => {
    if (!delivery?.dropoff) return null;
    const origin = riderLocation ?? delivery.pickup;
    if (!origin) return null;
    return formatDistanceAndEta(
      distanceKmBetween(origin, delivery.dropoff),
      isBicycle
    );
  }, [riderLocation, delivery?.dropoff, delivery?.pickup, isBicycle]);

  const handleOpenNavigation = useCallback(async () => {
    const targetCoord =
      stage === "pickup" ? delivery?.pickup : delivery?.dropoff;
    const targetAddress = (
      stage === "pickup" ? delivery?.pickupAddress : delivery?.dropoffAddress
    )?.trim();

    if (!targetCoord && !targetAddress) {
      toast.warning(
        "Destination unavailable",
        `No ${stage === "pickup" ? "pickup" : "drop-off"} coordinates or address were found.`
      );
      return;
    }

    const preferAddress =
      Boolean(targetAddress) &&
      (!targetCoord || hasSpecificStreetAddress(targetAddress));

    const navAddress =
      preferAddress && targetAddress
        ? formatNavigationAddress(targetAddress, cityCode)
        : undefined;

    const encodedAddress = navAddress ? encodeURIComponent(navAddress) : "";
    const coordParam = targetCoord
      ? `${targetCoord.lat},${targetCoord.lng}`
      : "";
    const encodedCoord = targetCoord
      ? `${targetCoord.lat}%2C${targetCoord.lng}`
      : "";

    const destParam = navAddress ? encodedAddress : coordParam;

    // Nigeria (NG) is officially supported for two-wheeler routing
    const googleTravelMode = isBicycle
      ? "bicycling"
      : vehicleClass === "BIKE"
        ? "two-wheeler"
        : "driving";

    const googleUrl = `https://www.google.com/maps/dir/?api=1&destination=${destParam}&travelmode=${googleTravelMode}&dir_action=navigate`;

    const wazeUrl = navAddress
      ? `https://waze.com/ul?q=${encodedAddress}&navigate=yes`
      : `https://waze.com/ul?ll=${encodedCoord}&navigate=yes`;

    // Legacy Apple Maps URLs support dirflg=d/w/r across all iOS versions
    const appleMapsUrl = `https://maps.apple.com/?daddr=${destParam}&dirflg=d`;

    const primaryUrl =
      preferredNavApp === "WAZE"
        ? wazeUrl
        : preferredNavApp === "APPLE_MAPS" && Platform.OS === "ios"
          ? appleMapsUrl
          : googleUrl;

    try {
      await Linking.openURL(primaryUrl);
    } catch {
      if (primaryUrl !== googleUrl) {
        await Linking.openURL(googleUrl).catch(() =>
          toast.error(
            "Could not open maps",
            "Please open your maps app manually."
          )
        );
      } else {
        toast.error(
          "Could not open maps",
          "Please open your maps app manually."
        );
      }
    }
  }, [stage, delivery, cityCode, vehicleClass, preferredNavApp, isBicycle]);

  const handleCallRecipient = useCallback(async () => {
    const raw = delivery?.recipientPhone ?? "";
    const cleaned = raw.replace(/[^\d+]/g, "");
    if (!cleaned) {
      toast.warning("Phone unavailable", "No recipient phone number on file.");
      return;
    }
    try {
      await Linking.openURL(`tel:${cleaned}`);
    } catch {
      toast.error("Could not place call", raw);
    }
  }, [delivery?.recipientPhone]);

  const handleClosePaymentModal = useCallback(() => {
    setPaymentModalOpen(false);
  }, []);

  const handlePaymentConfirmed = useCallback(
    (payload: PaymentConfirmedPayload) => {
      setDelivery((prev) =>
        prev
          ? {
              ...prev,
              paymentStatus: "PAID",
              podSettled: prev.isPod ? true : prev.podSettled,
              paidAmountNgn:
                payload.amountNgn > 0 ? payload.amountNgn : prev.paidAmountNgn,
            }
          : prev
      );
    },
    []
  );

  const handlePaymentStateChanged = useCallback(
    (status: string) => {
      if (status === "REFUND_PENDING") {
        setDelivery((prev) =>
          prev ? { ...prev, paymentStatus: "REFUND_PENDING" } : prev
        );
      }
      void refreshDeliveryFromDb();
    },
    [refreshDeliveryFromDb]
  );

  const handleCapturePhoto = async () => {
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== "granted") {
      toast.warning(
        "Camera access required",
        "Allow camera permission to take a proof-of-delivery photo."
      );
      return;
    }

    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      aspect: [4, 3],
      quality: 0.7,
    });

    if (result.canceled || !result.assets?.[0]) return;

    const asset = result.assets[0];
    setPhotoUri(asset.uri);
    setPhotoUrl(null);
    setUploading(true);

    try {
      const response = await fetch(asset.uri);
      const arrayBuffer = await response.arrayBuffer();

      if (arrayBuffer.byteLength === 0) {
        throw new Error("Captured photo is empty. Please retake it.");
      }

      if (arrayBuffer.byteLength > MAX_UPLOAD_BYTES) {
        throw new Error("Photo exceeds the 5 MB limit. Please retake it.");
      }

      const contentType =
        asset.mimeType && ALLOWED_MIME_TYPES.has(asset.mimeType)
          ? asset.mimeType
          : "image/jpeg";
      const extension =
        contentType === "image/png"
          ? "png"
          : contentType === "image/webp"
            ? "webp"
            : "jpg";
      const proofFolder = stage === "pickup" ? "pickup" : "dropoff";
      const filePath = `${deliveryId}/${proofFolder}-${Date.now()}.${extension}`;

      const { error: uploadError } = await supabase.storage
        .from("delivery-proofs")
        .upload(filePath, arrayBuffer, {
          contentType,
          upsert: false,
        });

      if (uploadError) throw uploadError;

      const { data: signedUrlData, error: signedUrlError } =
        await supabase.storage
          .from("delivery-proofs")
          .createSignedUrl(filePath, SIGNED_URL_EXPIRY_SECONDS);

      if (signedUrlError || !signedUrlData?.signedUrl) {
        throw (
          signedUrlError ?? new Error("Could not generate proof photo URL.")
        );
      }

      setPhotoUrl(signedUrlData.signedUrl);
    } catch (err: unknown) {
      setPhotoUri(null);
      setPhotoUrl(null);
      if (__DEV__) {
        console.error("[UPLOAD] delivery-proofs error:", err);
      }
      toast.error(
        "Upload failed",
        extractErrorMessage(err, "Could not upload photo.")
      );
    } finally {
      setUploading(false);
    }
  };

  const handleConfirm = async () => {
    if (stage === "dropoff" && !paymentComplete) {
      toast.warning(
        "Payment required",
        "Collect and verify payment before completing drop-off."
      );
      if (!isDisputed) setPaymentModalOpen(true);
      return;
    }

    if (pin.trim().length !== 4) {
      toast.warning("Invalid PIN", "Enter the 4-digit code.");
      return;
    }

    if (!photoUrl) {
      toast.warning(
        "Photo proof required",
        "Take a clear photo of the package before continuing."
      );
      return;
    }

    setLoading(true);
    try {
      if (stage === "pickup") {
        const res = await api.post(`/dispatch/deliveries/${deliveryId}/pickup`, {
          pickupPin: pin.trim(),
          pickupPhotoUrl: photoUrl,
        });

        const returned = res?.data?.data as Record<string, unknown> | undefined;
        if (returned && deliveryId) {
          const mapped = mapRowToDetails(
            returned,
            deliveryId,
            deliveryRef.current?.cityCode ?? fallbackCity,
            deliveryRef.current?.vehicleClass ?? fallbackVehicle,
            deliveryRef.current
          );
          deliveryRef.current = mapped;
          setDelivery(mapped);
          upsertActiveTrip({
            id: mapped.id,
            trackingCode: mapped.trackingCode ?? null,
            status:
              typeof returned.status === "string" && returned.status.trim()
                ? mapped.status
                : "PICKED_UP",
            pickupAddress: mapped.pickupAddress ?? null,
            dropoffAddress: mapped.dropoffAddress ?? null,
            recipientName: mapped.recipientName ?? null,
            deliveryFeeNgn: mapped.deliveryFeeNgn,
            updatedAt: new Date().toISOString(),
          });
        } else if (deliveryId) {
          updateActiveTripStatus(deliveryId, "PICKED_UP");
        }

        setPin("");
        setPhotoUri(null);
        setPhotoUrl(null);
        setStage("in_transit");
        toast.success(
          "Pickup confirmed",
          "Follow the route to the drop-off point."
        );
      } else {
        await api.post(
          `/dispatch/deliveries/${deliveryId}/dropoff`,
          {
            dropoffPin: pin.trim(),
            dropoffPhotoUrl: photoUrl,
          },
          {
            headers: {
              "Idempotency-Key": `dropoff-${deliveryId}`,
            },
          }
        );
        if (deliveryId) removeActiveTrip(deliveryId);
        toast.success(
          "Delivery complete",
          "Your earnings have been added to your wallet."
        );
        router.replace("/(rider)/earnings");
      }
    } catch (err: unknown) {
      const httpStatus = (err as { response?: { status?: number } })?.response
        ?.status;
      if (httpStatus === 402 && stage === "dropoff") {
        await refreshDeliveryFromDb();
        toast.warning(
          "Payment not confirmed",
          "Complete payment inside Senddly before finishing handover."
        );
        setPaymentModalOpen(true);
        return;
      }
      toast.error(
        "Verification failed",
        extractErrorMessage(err, "Could not verify PIN.")
      );
    } finally {
      setLoading(false);
    }
  };

  if (hydrating) {
    return (
      <View style={styles.loadingScreen}>
        <StatusBar barStyle="dark-content" />
        <ActivityIndicator color="#059669" size="small" />
      </View>
    );
  }

  // Stage 2: Full-bleed dark navigation map
  if (stage === "in_transit") {
    return (
      <View style={styles.mapScreen}>
        <StatusBar barStyle="light-content" />

        <LiveMap
          theme="dark"
          fullBleed
          activeLeg="dropoff"
          pickup={delivery?.pickup}
          dropoff={delivery?.dropoff}
          riderLocation={riderLocation}
          riderHeading={riderHeading}
          riderVehicleClass={vehicleClass}
          riderBikeType={bikeType}
          edgeTopInset={insets.top + 64}
          edgeBottomInset={sheetHeight}
        />

        <View
          style={[
            styles.topHud,
            { top: Math.max(insets.top, 16) + 8 },
          ]}
        >
          <Pressable
            onPress={() => router.back()}
            style={styles.hudCircle}
            accessibilityLabel="Go back"
          >
            <ArrowLeft size={19} color="#FFFFFF" strokeWidth={2.2} />
          </Pressable>

          <View style={styles.statusPill}>
            <View style={styles.pulseDot} />
            <Text style={styles.statusPillText} numberOfLines={1}>
              {delivery?.trackingCode
                ? `In transit · ${delivery.trackingCode}`
                : "In transit"}
            </Text>
          </View>

          {deliveryId ? (
            <ChatActionButton
              deliveryId={deliveryId}
              role="RIDER"
              variant="dark"
            />
          ) : (
            <View style={{ width: 42 }} />
          )}
        </View>

        {etaPillText ? (
          <View style={[styles.etaBadge, { bottom: sheetHeight + 16 }]}>
            <MapPin size={13} color="#10B981" strokeWidth={2.4} />
            <Text style={styles.etaBadgeText}>{etaPillText}</Text>
          </View>
        ) : null}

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

          <View style={styles.darkEyebrowRow}>
            <Text style={styles.sheetEyebrow}>Drop-off point</Text>
            {showSenderBadge && senderDisplayName ? (
              <View style={styles.darkSenderPill}>
                <Text style={styles.darkSenderPillLabel}>Sender</Text>
                <Text style={styles.darkSenderPillName} numberOfLines={1}>
                  {senderDisplayName}
                </Text>
              </View>
            ) : null}
          </View>
          <Text style={styles.sheetAddress} numberOfLines={2}>
            {delivery?.dropoffAddress ?? "Proceed to the drop-off location"}
          </Text>

          {delivery ? (
            paymentComplete ? (
              <View style={styles.darkPaidStrip}>
                <ShieldCheck size={15} color="#10B981" strokeWidth={2.3} />
                <Text style={styles.darkPaidText} numberOfLines={1}>
                  Payment verified
                  {delivery.paidAmountNgn > 0
                    ? ` · ${formatNgn(delivery.paidAmountNgn)}`
                    : ""}
                </Text>
              </View>
            ) : (
              <View style={styles.darkPayCard}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={styles.darkPayEyebrow} numberOfLines={1}>
                    {getPaymentMethodLabel(delivery)}
                  </Text>
                  <Text style={styles.darkPayAmount}>
                    {formatNgn(amountDueNgn)} due
                  </Text>
                </View>
                <Pressable
                  disabled={isDisputed}
                  onPress={() => setPaymentModalOpen(true)}
                  style={[
                    styles.darkPayBtn,
                    isDisputed && { opacity: 0.5 },
                  ]}
                >
                  <CreditCard size={14} color="#0B0F19" strokeWidth={2.3} />
                  <Text style={styles.darkPayBtnText}>
                    {isDisputed ? "Disputed" : "Make payment here"}
                  </Text>
                </Pressable>
              </View>
            )
          ) : null}

          <View style={styles.recipientCard}>
            <View style={{ flex: 1, paddingRight: 12 }}>
              <Text style={styles.recipientLabel}>Recipient</Text>
              <Text style={styles.recipientName} numberOfLines={1}>
                {delivery?.recipientName ?? "Package recipient"}
              </Text>
              {delivery?.recipientPhone ? (
                <Text style={styles.recipientPhone} numberOfLines={1}>
                  {delivery.recipientPhone}
                </Text>
              ) : null}
            </View>

            <Pressable
              onPress={handleCallRecipient}
              style={styles.callButton}
              accessibilityLabel="Call recipient"
            >
              <Phone size={18} color="#10B981" strokeWidth={2.2} />
            </Pressable>
          </View>

          <View style={styles.actionsRow}>
            <Pressable
              onPress={() => void handleOpenNavigation()}
              style={styles.navigateButton}
            >
              <Navigation size={16} color="#FFFFFF" strokeWidth={2.2} />
              <Text style={styles.navigateButtonText}>Navigate</Text>
            </Pressable>

            <Pressable
              onPress={() => setStage("dropoff")}
              style={styles.arrivedButton}
            >
              <CheckCircle2 size={17} color="#FFFFFF" strokeWidth={2.3} />
              <Text style={styles.arrivedButtonText}>Arrived at drop-off</Text>
            </Pressable>
          </View>
        </View>

        {deliveryId ? (
          <PaystackCheckoutModal
            visible={paymentModalOpen}
            deliveryId={deliveryId}
            trackingCode={delivery?.trackingCode}
            onClose={handleClosePaymentModal}
            onPaymentConfirmed={handlePaymentConfirmed}
            onPaymentStateChanged={handlePaymentStateChanged}
          />
        ) : null}
      </View>
    );
  }

  // Stage 1 (Pickup) & Stage 3 (Drop-off) verification forms
  return (
    <SafeAreaView className="flex-1 bg-surface">
      <StatusBar barStyle="dark-content" />
      <ScrollView
        className="px-6 pt-6"
        contentContainerStyle={{ paddingBottom: 32 }}
        keyboardShouldPersistTaps="handled"
      >
        <View className="flex-row items-center justify-between pt-1 pr-1 mb-4">
          <Pressable
            onPress={() =>
              stage === "dropoff" ? setStage("in_transit") : router.back()
            }
            className="flex-row items-center gap-2 py-1.5"
          >
            <ArrowLeft size={16} color="#0B0F19" strokeWidth={2.2} />
            <Text className="font-semibold text-sm text-obsidian">
              {stage === "dropoff" ? "Back to map" : "Back"}
            </Text>
          </Pressable>

          {deliveryId ? (
            <ChatActionButton
              deliveryId={deliveryId}
              role="RIDER"
              variant="light"
            />
          ) : null}
        </View>

        <Text className="font-bold text-2xl tracking-tight text-obsidian">
          {stage === "pickup" ? "Confirm pickup" : "Confirm drop-off"}
        </Text>
        <Text className="font-sans text-sm text-slate-secondary mt-1.5 mb-6 leading-5">
          {stage === "pickup"
            ? "Ask the sender for their 4-digit pickup code and take a photo of the package to begin."
            : "Verify payment first, then collect the recipient's 4-digit delivery code and handover photo."}
        </Text>

        {showSenderBadge && senderDisplayName ? (
          <View style={styles.lightSenderCard}>
            <View style={styles.lightSenderAvatar}>
              <Text style={styles.lightSenderInitials}>
                {getSenderInitials(senderDisplayName)}
              </Text>
            </View>
            <View style={styles.lightSenderMeta}>
              <Text style={styles.lightSenderEyebrow}>Sender</Text>
              <Text style={styles.lightSenderName} numberOfLines={1}>
                {senderDisplayName}
              </Text>
            </View>
            <View style={styles.ongoingTag}>
              <View style={styles.ongoingTagDot} />
              <Text style={styles.ongoingTagText}>Active</Text>
            </View>
          </View>
        ) : null}

        {stage === "pickup" && (delivery?.pickup || delivery?.pickupAddress) ? (
          <View style={styles.pickupCard}>
            <View style={styles.pickupAddressRow}>
              <View style={styles.pickupPinWrap}>
                <MapPin size={17} color="#059669" strokeWidth={2.3} />
              </View>
              <View style={styles.pickupAddressMeta}>
                <Text style={styles.pickupEyebrow}>Pickup location</Text>
                <Text style={styles.pickupAddressText} numberOfLines={2}>
                  {delivery.pickupAddress ?? "Open maps for pickup pin"}
                </Text>
              </View>
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Navigate to pickup"
              onPress={() => void handleOpenNavigation()}
              android_ripple={{ color: "rgba(255,255,255,0.2)" }}
              style={styles.pickupNavPressable}
            >
              <View style={styles.pickupNavBtnInner}>
                <View style={styles.pickupNavBtnLeft}>
                  <Navigation size={17} color="#FFFFFF" strokeWidth={2.4} />
                  <Text style={styles.pickupNavBtnText}>Navigate to pickup</Text>
                </View>
                <ChevronRight size={18} color="#D1FAE5" strokeWidth={2.4} />
              </View>
            </Pressable>
          </View>
        ) : null}

        {stage === "dropoff" && delivery ? (
          paymentComplete ? (
            <View style={styles.lightPaidCard}>
              <View style={styles.lightPaidIcon}>
                <ShieldCheck size={20} color="#059669" strokeWidth={2.3} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.lightPaidTitle}>
                  Payment verified
                  {delivery.paidAmountNgn > 0
                    ? ` · ${formatNgn(delivery.paidAmountNgn)}`
                    : ""}
                </Text>
                <Text style={styles.lightPaidSub}>
                  Safe to collect the 4-digit delivery PIN and hand over the
                  package.
                </Text>
              </View>
            </View>
          ) : (
            <View style={styles.lightDueCard}>
              <View style={styles.lightDueHeader}>
                <View style={styles.lightDueTag}>
                  <AlertTriangle size={13} color="#B45309" strokeWidth={2.3} />
                  <Text style={styles.lightDueTagText}>
                    {delivery.paymentStatus === "REFUND_PENDING"
                      ? "Refund pending"
                      : delivery.paymentStatus === "REFUNDED"
                        ? "Previously refunded"
                        : delivery.paymentStatus === "DISPUTED"
                          ? "Payment disputed"
                          : "Payment required before handover"}
                  </Text>
                </View>
                <Text style={styles.lightDueMethod}>
                  {getPaymentMethodLabel(delivery)}
                </Text>
              </View>

              <Text style={styles.lightDueAmount}>
                {formatNgn(amountDueNgn)}
              </Text>

              {delivery.isPod && delivery.podItemAmountNgn > 0 ? (
                <Text style={styles.lightDueBreakdown}>
                  Item {formatNgn(delivery.podItemAmountNgn)} + Delivery fee{" "}
                  {formatNgn(delivery.deliveryFeeNgn)}
                </Text>
              ) : (
                <Text style={styles.lightDueBreakdown}>
                  Delivery fee due before package release
                </Text>
              )}

              <Text style={styles.lightDueWarn}>
                Do not accept bank alert screenshots. Collect payment inside
                Senddly so Paystack confirms it instantly.
              </Text>

              <Pressable
                disabled={isDisputed}
                onPress={() => setPaymentModalOpen(true)}
                style={[styles.collectBtn, isDisputed && { opacity: 0.5 }]}
              >
                <CreditCard size={17} color="#FFFFFF" strokeWidth={2.3} />
                <Text style={styles.collectBtnText}>
                  {isDisputed
                    ? "Contact support — disputed"
                    : delivery.paymentStatus === "PENDING"
                      ? "Resume / verify payment"
                      : "Make payment here"}
                </Text>
              </Pressable>
            </View>
          )
        ) : null}

        <View className="gap-5 mb-8">
          <Input
            label={stage === "pickup" ? "Pickup PIN" : "Delivery PIN"}
            placeholder="0000"
            value={pin}
            onChangeText={(val) => setPin(val.replace(/\D/g, "").slice(0, 4))}
            keyboardType="number-pad"
            maxLength={4}
          />

          <View>
            <Text className="font-medium text-sm text-obsidian mb-2">
              {stage === "pickup"
                ? "Pickup photo proof"
                : "Delivery photo proof"}
            </Text>

            {photoUri ? (
              <View className="rounded-2xl overflow-hidden border border-surface-border bg-surface-subtle">
                <Image
                  source={{ uri: photoUri }}
                  className="w-full h-52"
                  resizeMode="cover"
                />
                {uploading ? (
                  <View className="absolute inset-0 bg-black/45 items-center justify-center">
                    <ActivityIndicator color="#FFFFFF" size="small" />
                    <Text className="font-medium text-xs text-white mt-2">
                      Uploading photo...
                    </Text>
                  </View>
                ) : (
                  <Pressable
                    onPress={handleCapturePhoto}
                    className="flex-row items-center justify-center gap-2 py-3 bg-surface border-t border-surface-border"
                  >
                    <RefreshCw size={15} color="#0B0F19" />
                    <Text className="font-semibold text-xs text-obsidian">
                      Retake photo
                    </Text>
                  </Pressable>
                )}
              </View>
            ) : (
              <Pressable
                onPress={handleCapturePhoto}
                className="h-44 rounded-2xl border border-dashed border-surface-border bg-surface-subtle items-center justify-center gap-2"
              >
                <View className="w-11 h-11 rounded-full bg-surface border border-surface-border items-center justify-center">
                  <Camera size={20} color="#0B0F19" />
                </View>
                <Text className="font-semibold text-sm text-obsidian">
                  Take photo
                </Text>
                <Text className="font-sans text-xs text-slate-secondary">
                  Opens your device camera
                </Text>
              </Pressable>
            )}
          </View>
        </View>

        <Button
          label={
            stage === "pickup"
              ? "Start delivery"
              : paymentComplete
                ? "Complete delivery"
                : "Verify payment to complete"
          }
          loading={loading}
          disabled={
            uploading ||
            !photoUrl ||
            pin.trim().length !== 4 ||
            (stage === "dropoff" && !paymentComplete)
          }
          onPress={handleConfirm}
        />
      </ScrollView>

      {deliveryId ? (
        <PaystackCheckoutModal
          visible={paymentModalOpen}
          deliveryId={deliveryId}
          trackingCode={delivery?.trackingCode}
          onClose={handleClosePaymentModal}
          onPaymentConfirmed={handlePaymentConfirmed}
          onPaymentStateChanged={handlePaymentStateChanged}
        />
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  loadingScreen: {
    flex: 1,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  mapScreen: {
    flex: 1,
    backgroundColor: "#222730",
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
    backgroundColor: "#1D2128",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)",
    alignItems: "center",
    justifyContent: "center",
    elevation: 6,
  },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    maxWidth: "70%",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: "#1D2128",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)",
    elevation: 6,
  },
  pulseDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "#10B981",
  },
  statusPillText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "600",
  },
  etaBadge: {
    position: "absolute",
    left: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: "#1D2128",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
    elevation: 6,
  },
  etaBadgeText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "700",
  },
  bottomSheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "#1A1D23",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    paddingHorizontal: 20,
    paddingTop: 10,
    elevation: 16,
  },
  sheetHandle: {
    alignSelf: "center",
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: "#3B4250",
    marginBottom: 14,
  },
  sheetEyebrow: {
    color: "#94A3B8",
    fontSize: 12,
    fontWeight: "500",
  },
  sheetAddress: {
    color: "#FFFFFF",
    fontSize: 18,
    fontWeight: "700",
    marginTop: 2,
    marginBottom: 12,
    lineHeight: 24,
  },
  darkPaidStrip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    backgroundColor: "rgba(16, 185, 129, 0.14)",
    borderWidth: 1,
    borderColor: "rgba(16, 185, 129, 0.3)",
    marginBottom: 12,
  },
  darkPaidText: {
    color: "#A7F3D0",
    fontSize: 12,
    fontWeight: "700",
  },
  darkPayCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: "rgba(245, 158, 11, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(245, 158, 11, 0.34)",
    marginBottom: 12,
  },
  darkPayEyebrow: {
    color: "#FCD34D",
    fontSize: 11,
    fontWeight: "600",
  },
  darkPayAmount: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "800",
    marginTop: 1,
  },
  darkPayBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 36,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: "#FBBF24",
  },
  darkPayBtnText: {
    color: "#0B0F19",
    fontSize: 12,
    fontWeight: "700",
  },
  recipientCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#232730",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.06)",
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 14,
  },
  recipientLabel: {
    color: "#94A3B8",
    fontSize: 11,
    fontWeight: "500",
  },
  recipientName: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "600",
    marginTop: 2,
  },
  recipientPhone: {
    color: "#CBD5E1",
    fontSize: 12,
    marginTop: 1,
  },
  callButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: "rgba(16, 185, 129, 0.14)",
    borderWidth: 1,
    borderColor: "rgba(16, 185, 129, 0.35)",
    alignItems: "center",
    justifyContent: "center",
  },
  actionsRow: {
    flexDirection: "row",
    gap: 10,
  },
  navigateButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    height: 50,
    paddingHorizontal: 18,
    borderRadius: 14,
    backgroundColor: "#282D37",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.1)",
  },
  navigateButtonText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "600",
  },
  arrivedButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    height: 50,
    borderRadius: 14,
    backgroundColor: "#059669",
  },
  arrivedButtonText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "700",
  },
  lightPaidCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 16,
    backgroundColor: "#ECFDF5",
    borderWidth: 1,
    borderColor: "#A7F3D0",
    marginBottom: 20,
  },
  lightPaidIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "#D1FAE5",
    alignItems: "center",
    justifyContent: "center",
  },
  lightPaidTitle: {
    fontSize: 14,
    fontWeight: "700",
    color: "#065F46",
  },
  lightPaidSub: {
    fontSize: 12,
    lineHeight: 17,
    color: "#047857",
    marginTop: 2,
  },
  lightDueCard: {
    padding: 16,
    borderRadius: 18,
    backgroundColor: "#FFFBEB",
    borderWidth: 1,
    borderColor: "#FDE68A",
    marginBottom: 20,
  },
  lightDueHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginBottom: 8,
  },
  lightDueTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: "#FEF3C7",
  },
  lightDueTagText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#92400E",
  },
  lightDueMethod: {
    fontSize: 11,
    fontWeight: "600",
    color: "#78350F",
  },
  lightDueAmount: {
    fontSize: 28,
    fontWeight: "800",
    color: "#0B0F19",
    letterSpacing: -0.5,
  },
  lightDueBreakdown: {
    fontSize: 12,
    color: "#78350F",
    marginTop: 2,
  },
  lightDueWarn: {
    fontSize: 11,
    lineHeight: 16,
    color: "#92400E",
    marginTop: 10,
    marginBottom: 14,
  },
  collectBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    height: 46,
    borderRadius: 12,
    backgroundColor: "#0B0F19",
  },
  collectBtnText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "700",
  },
  darkEyebrowRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  darkSenderPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    maxWidth: "62%",
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: "rgba(16, 185, 129, 0.14)",
    borderWidth: 1,
    borderColor: "rgba(16, 185, 129, 0.28)",
  },
  darkSenderPillLabel: {
    color: "#6EE7B7",
    fontSize: 10,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  darkSenderPillName: {
    color: "#FFFFFF",
    fontSize: 11.5,
    fontWeight: "600",
    flexShrink: 1,
  },
  lightSenderCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 16,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    marginBottom: 12,
  },
  lightSenderAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "#0B0F19",
    alignItems: "center",
    justifyContent: "center",
  },
  lightSenderInitials: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "700",
    letterSpacing: 0.4,
  },
  lightSenderMeta: {
    flex: 1,
    minWidth: 0,
  },
  lightSenderEyebrow: {
    color: "#6B7280",
    fontSize: 10.5,
    fontWeight: "600",
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  lightSenderName: {
    color: "#0B0F19",
    fontSize: 15,
    fontWeight: "700",
    marginTop: 1,
  },
  ongoingTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: "#ECFDF5",
    borderWidth: 1,
    borderColor: "#A7F3D0",
  },
  ongoingTagDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#059669",
  },
  ongoingTagText: {
    color: "#047857",
    fontSize: 11,
    fontWeight: "700",
  },
  pickupCard: {
    padding: 14,
    borderRadius: 18,
    backgroundColor: "#F9FAFB",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    marginBottom: 20,
    gap: 12,
  },
  pickupAddressRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  pickupPinWrap: {
    width: 36,
    height: 36,
    borderRadius: 11,
    backgroundColor: "#ECFDF5",
    borderWidth: 1,
    borderColor: "#A7F3D0",
    alignItems: "center",
    justifyContent: "center",
  },
  pickupAddressMeta: {
    flex: 1,
    minWidth: 0,
  },
  pickupEyebrow: {
    color: "#6B7280",
    fontSize: 10.5,
    fontWeight: "600",
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  pickupAddressText: {
    color: "#0B0F19",
    fontSize: 14,
    fontWeight: "600",
    lineHeight: 19,
    marginTop: 1,
  },
  pickupNavPressable: {
    borderRadius: 13,
    overflow: "hidden",
  },
  pickupNavBtnInner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    height: 48,
    paddingHorizontal: 16,
    borderRadius: 13,
    backgroundColor: "#059669",
  },
  pickupNavBtnLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
  },
  pickupNavBtnText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "700",
    letterSpacing: -0.1,
  },
});