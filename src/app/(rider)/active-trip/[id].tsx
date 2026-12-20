import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Linking,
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
  ArrowLeft,
  Camera,
  CheckCircle2,
  MapPin,
  Navigation,
  Phone,
  RefreshCw,
} from "lucide-react-native";
import { api } from "@/lib/api";
import { toast } from "@/lib/feedback";
import { getSocket } from "@/lib/socket";
import { supabase } from "@/lib/supabase";
import { useAuthStore } from "@/store/auth.store";
// Adjust this path if LiveMap lives in a subfolder (e.g. "@/components/map/LiveMap")
import { Coordinate, LiveMap } from "@/components/LiveMap";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";

type TripStage = "pickup" | "in_transit" | "dropoff";
type CityCode = "LOS" | "ABV" | "PHC";
type VehicleClass = "BIKE" | "MINI_VAN" | "TRUCK";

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
  recipientName?: string;
  recipientPhone?: string;
}

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const SIGNED_URL_EXPIRY_SECONDS = 60 * 60 * 24 * 7; // 7 days
const ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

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

function formatDistanceAndEta(distanceKm: number): string {
  const distanceLabel =
    distanceKm < 1
      ? `${Math.max(50, Math.round(distanceKm * 1000))} m`
      : `${distanceKm.toFixed(1)} km`;
  const etaMinutes = Math.max(1, Math.round((distanceKm / 22) * 60));
  return `${etaMinutes} min · ${distanceLabel}`;
}

function mapRowToDetails(
  row: Record<string, unknown>,
  fallbackId: string,
  fallbackCity: CityCode,
  fallbackVehicle: VehicleClass
): DeliveryDetails {
  const cityRaw = String(row.city_code ?? row.cityCode ?? fallbackCity);
  const vehicleRaw = String(
    row.vehicle_class_requested ??
      row.vehicle_class ??
      row.vehicleClassRequested ??
      row.vehicleClass ??
      fallbackVehicle
  );

  const pickup =
    parseLocation(row.pickup_location ?? row.pickupLocation) ??
    toCoord(row.pickup_lat ?? row.pickupLat, row.pickup_lng ?? row.pickupLng);
  const dropoff =
    parseLocation(row.dropoff_location ?? row.dropoffLocation) ??
    toCoord(
      row.dropoff_lat ?? row.dropoffLat,
      row.dropoff_lng ?? row.dropoffLng
    );

  if (__DEV__) {
    if (row.pickup_location && !pickup) {
      console.warn(
        "[ACTIVE_TRIP] could not parse pickup_location:",
        row.pickup_location
      );
    }
    if (row.dropoff_location && !dropoff) {
      console.warn(
        "[ACTIVE_TRIP] could not parse dropoff_location:",
        row.dropoff_location
      );
    }
  }

  return {
    id: String(row.id ?? fallbackId),
    status: String(row.status ?? "ASSIGNED"),
    trackingCode: (row.tracking_code ?? row.trackingCode) as string | undefined,
    cityCode: (["LOS", "ABV", "PHC"].includes(cityRaw)
      ? cityRaw
      : fallbackCity) as CityCode,
    vehicleClass: (["BIKE", "MINI_VAN", "TRUCK"].includes(vehicleRaw)
      ? vehicleRaw
      : fallbackVehicle) as VehicleClass,
    pickup,
    dropoff,
    pickupAddress: (row.pickup_address ?? row.pickupAddress) as
      | string
      | undefined,
    dropoffAddress: (row.dropoff_address ?? row.dropoffAddress) as
      | string
      | undefined,
    recipientName: (row.recipient_name ?? row.recipientName) as
      | string
      | undefined,
    recipientPhone: (row.recipient_phone ?? row.recipientPhone) as
      | string
      | undefined,
  };
}

export default function ActiveTripScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string | string[] }>();
  const deliveryId = Array.isArray(id) ? id[0] : id;

  const user = useAuthStore((s) => s.user);
  const riderMeta = user as
    | (typeof user & {
        city_code?: CityCode;
        vehicle_class?: VehicleClass;
        rider_profile?: { city_code?: CityCode; vehicle_class?: VehicleClass };
      })
    | null;
  const fallbackCity: CityCode =
    riderMeta?.city_code ?? riderMeta?.rider_profile?.city_code ?? "LOS";
  const fallbackVehicle: VehicleClass =
    riderMeta?.vehicle_class ?? riderMeta?.rider_profile?.vehicle_class ?? "BIKE";

  const [hydrating, setHydrating] = useState(true);
  const [stage, setStage] = useState<TripStage>("pickup");
  const [delivery, setDelivery] = useState<DeliveryDetails | null>(null);
  const [riderLocation, setRiderLocation] = useState<Coordinate | null>(null);
  const [riderHeading, setRiderHeading] = useState<number>(0);
  const [sheetHeight, setSheetHeight] = useState(290);

  const [pin, setPin] = useState("");
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [loading, setLoading] = useState(false);

  // Hydrate delivery state from Supabase so reloads mid-trip resume on the right stage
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
            "id, status, city_code, vehicle_class_requested, tracking_code, pickup_address, dropoff_address, pickup_location, dropoff_location, recipient_name, recipient_phone"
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
          setDelivery(details);

          if (details.status === "DELIVERED") {
            router.replace("/(rider)/earnings");
            return;
          }
          if (details.status === "CANCELLED") {
            toast.warning(
              "Order cancelled",
              "This delivery was cancelled by the sender."
            );
            router.replace("/(rider)/radar");
            return;
          }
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
  }, [deliveryId, fallbackCity, fallbackVehicle, router]);

  // Listen for sender cancellation before pickup
  useEffect(() => {
    if (!deliveryId) return;
    let mounted = true;
    let socketRef: Awaited<ReturnType<typeof getSocket>> | null = null;

    const onCancelled = (payload: {
      deliveryId: string;
      trackingCode?: string;
      reason?: string | null;
    }) => {
      if (!mounted || payload.deliveryId !== deliveryId) return;
      toast.warning(
        "Delivery cancelled",
        payload.reason
          ? `Sender cancelled: ${payload.reason}`
          : "The sender cancelled this delivery."
      );
      router.replace("/(rider)/radar");
    };

    const attach = async () => {
      const socket = await getSocket();
      if (!mounted) return;
      socketRef = socket;
      socket.off("delivery:cancelled", onCancelled);
      socket.on("delivery:cancelled", onCancelled);
    };

    void attach();
    return () => {
      mounted = false;
      if (socketRef) {
        socketRef.off("delivery:cancelled", onCancelled);
      }
    };
  }, [deliveryId, router]);

  // Stream rider GPS to both the local dark map and the backend socket
  const cityCode = delivery?.cityCode ?? fallbackCity;
  const vehicleClass = delivery?.vehicleClass ?? fallbackVehicle;

  useEffect(() => {
    let mounted = true;
    let timer: ReturnType<typeof setInterval> | null = null;

    const startTracking = async () => {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (!mounted || status !== "granted") return;

      const socket = await getSocket();
      if (!mounted) return;

      const emitLocation = async () => {
        if (!mounted) return;
        try {
          const loc = await Location.getCurrentPositionAsync({
            accuracy: Location.Accuracy.High,
          });
          if (!mounted) return;

          const coords: Coordinate = {
            lat: loc.coords.latitude,
            lng: loc.coords.longitude,
          };
          setRiderLocation(coords);

          if (
            typeof loc.coords.heading === "number" &&
            Number.isFinite(loc.coords.heading) &&
            loc.coords.heading >= 0
          ) {
            setRiderHeading(loc.coords.heading);
          }

          socket.emit("courier:location:update", {
            cityCode,
            lat: coords.lat,
            lng: coords.lng,
            vehicleClass,
          });
        } catch {
          // Ignore transient GPS read glitches during polling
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
  }, [cityCode, vehicleClass]);

  const etaPillText = useMemo(() => {
    if (!delivery?.dropoff) return null;
    const origin = riderLocation ?? delivery.pickup;
    if (!origin) return null;
    return formatDistanceAndEta(distanceKmBetween(origin, delivery.dropoff));
  }, [riderLocation, delivery?.dropoff, delivery?.pickup]);

  const handleOpenNavigation = useCallback(async () => {
    const dest = delivery?.dropoff
      ? `${delivery.dropoff.lat},${delivery.dropoff.lng}`
      : delivery?.dropoffAddress
        ? encodeURIComponent(delivery.dropoffAddress)
        : null;

    if (!dest) {
      toast.warning(
        "Destination unavailable",
        "No drop-off coordinates or address were found for this delivery."
      );
      return;
    }

    const url = `https://www.google.com/maps/dir/?api=1&destination=${dest}&travelmode=driving`;
    try {
      await Linking.openURL(url);
    } catch {
      toast.error("Could not open maps", "Please open your maps app manually.");
    }
  }, [delivery?.dropoff, delivery?.dropoffAddress]);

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
          setDelivery((prev) => {
            const parsed = mapRowToDetails(
              returned,
              deliveryId,
              prev?.cityCode ?? fallbackCity,
              prev?.vehicleClass ?? fallbackVehicle
            );
            return {
              ...prev,
              ...parsed,
              pickup: parsed.pickup ?? prev?.pickup,
              dropoff: parsed.dropoff ?? prev?.dropoff,
              pickupAddress: parsed.pickupAddress ?? prev?.pickupAddress,
              dropoffAddress: parsed.dropoffAddress ?? prev?.dropoffAddress,
              recipientName: parsed.recipientName ?? prev?.recipientName,
              recipientPhone: parsed.recipientPhone ?? prev?.recipientPhone,
              trackingCode: parsed.trackingCode ?? prev?.trackingCode,
            };
          });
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
              "Idempotency-Key": `dropoff-${deliveryId}-${Date.now()}`,
            },
          }
        );
        toast.success(
          "Delivery complete",
          "Your earnings have been added to your wallet."
        );
        router.replace("/(rider)/earnings");
      }
    } catch (err: unknown) {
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

  // Stage 2: Full-bleed inDrive-style dark navigation map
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
          edgeTopInset={insets.top + 64}
          edgeBottomInset={sheetHeight}
        />

        {/* Floating Top HUD */}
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

          <View style={{ width: 42 }} />
        </View>

        {/* Floating ETA Callout Pill */}
        {etaPillText ? (
          <View
            style={[
              styles.etaBadge,
              { bottom: sheetHeight + 16 },
            ]}
          >
            <MapPin size={13} color="#10B981" strokeWidth={2.4} />
            <Text style={styles.etaBadgeText}>{etaPillText}</Text>
          </View>
        ) : null}

        {/* Dark Rounded Bottom Sheet */}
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

          <Text style={styles.sheetEyebrow}>Drop-off point</Text>
          <Text style={styles.sheetAddress} numberOfLines={2}>
            {delivery?.dropoffAddress ?? "Proceed to the drop-off location"}
          </Text>

          {/* Recipient Card */}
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

          {/* Actions Row */}
          <View style={styles.actionsRow}>
            <Pressable
              onPress={handleOpenNavigation}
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
        {stage === "dropoff" ? (
          <Pressable
            onPress={() => setStage("in_transit")}
            className="flex-row items-center gap-2 self-start mb-4 py-1.5"
          >
            <ArrowLeft size={16} color="#0B0F19" strokeWidth={2.2} />
            <Text className="font-semibold text-sm text-obsidian">
              Back to map
            </Text>
          </Pressable>
        ) : null}

        <Text className="font-bold text-2xl tracking-tight text-obsidian">
          {stage === "pickup" ? "Confirm pickup" : "Confirm drop-off"}
        </Text>
        <Text className="font-sans text-sm text-slate-secondary mt-1.5 mb-8 leading-5">
          {stage === "pickup"
            ? "Ask the sender for their 4-digit pickup code and take a photo of the package to begin."
            : "Ask the recipient for their 4-digit delivery code and snap a handover photo."}
        </Text>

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
          label={stage === "pickup" ? "Start delivery" : "Complete delivery"}
          loading={loading}
          disabled={uploading || !photoUrl || pin.trim().length !== 4}
          onPress={handleConfirm}
        />
      </ScrollView>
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
    marginBottom: 14,
    lineHeight: 24,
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
});