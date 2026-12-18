import { useEffect, useMemo, useState } from "react";
import { Dimensions, Pressable, Share, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ArrowLeft, Clock, Navigation, Share2, ShieldCheck } from "lucide-react-native";
import { getSocket } from "@/lib/socket";
import { LiveMap, type Coordinate } from "@/components/LiveMap";

const { height: SCREEN_HEIGHT } = Dimensions.get("window");

const STATUS_LABELS: Record<string, string> = {
  ASSIGNED: "Rider heading to pickup",
  RIDER_AT_PICKUP: "Rider arrived at pickup",
  PICKED_UP: "Package picked up",
  IN_TRANSIT: "On the way to drop-off",
  RIDER_AT_DROPOFF: "Rider arrived at destination",
  DELIVERED: "Delivered safely",
};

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

function estimateEtaMinutes(distanceKm: number): number {
  // Assumes ~22 km/h average urban courier speed with a 2-minute floor
  if (distanceKm <= 0.15) return 1;
  return Math.max(2, Math.round((distanceKm / 22) * 60));
}

export default function LiveTrackingScreen() {
  const router = useRouter();
  const { id, trackingCode, pickupPin } = useLocalSearchParams<{
    id: string;
    trackingCode?: string;
    pickupPin?: string;
  }>();

  const [status, setStatus] = useState("ASSIGNED");
  const [riderLocation, setRiderLocation] = useState<Coordinate | null>({
    lat: 6.458,
    lng: 3.455,
  });
  const [heading, setHeading] = useState<number | undefined>(undefined);

  // Matches the Lagos coordinates used in create-delivery.tsx
  const pickup: Coordinate = useMemo(() => ({ lat: 6.4474, lng: 3.4723 }), []);
  const dropoff: Coordinate = useMemo(() => ({ lat: 6.5244, lng: 3.3792 }), []);

  useEffect(() => {
    let active = true;

    const connect = async () => {
      const socket = await getSocket();
      socket.emit("delivery:room:join", id);

      socket.off("delivery:courier_telemetry");
      socket.on(
        "delivery:courier_telemetry",
        (payload: {
          deliveryId: string;
          lat: number;
          lng: number;
          heading?: number;
        }) => {
          if (!active || payload.deliveryId !== id) return;
          setRiderLocation({ lat: payload.lat, lng: payload.lng });
          if (typeof payload.heading === "number") {
            setHeading(payload.heading);
          }
        }
      );

      socket.off("delivery:status_changed");
      socket.on(
        "delivery:status_changed",
        (payload: { deliveryId: string; status: string }) => {
          if (!active || payload.deliveryId !== id) return;
          setStatus(payload.status);
        }
      );
    };

    void connect();
    return () => {
      active = false;
    };
  }, [id]);

  const isHeadingToPickup =
    status === "ASSIGNED" || status === "RIDER_AT_PICKUP";
  const target = isHeadingToPickup ? pickup : dropoff;

  const distanceKm = riderLocation ? haversineKm(riderLocation, target) : null;
  const etaMinutes = distanceKm !== null ? estimateEtaMinutes(distanceKm) : null;

  const handleShare = async () => {
    await Share.share({
      message: `Track my Rydenaija delivery (${trackingCode ?? id}) live in the app.`,
    });
  };

  return (
    <View className="flex-1 bg-surface">
      {/* Full-bleed Map Hero */}
      <View style={{ flex: 1 }}>
        <LiveMap
          pickup={pickup}
          dropoff={dropoff}
          riderLocation={riderLocation}
          height={Math.round(SCREEN_HEIGHT * 0.72)}
        />

        {/* Floating Top Controls */}
        <SafeAreaView
          edges={["top"]}
          className="absolute top-0 left-0 right-0 flex-row items-center justify-between px-5 pt-2"
        >
          <Pressable
            onPress={() => router.replace("/(sender)/home")}
            className="w-11 h-11 rounded-full bg-surface border border-surface-border items-center justify-center shadow-sm"
          >
            <ArrowLeft size={19} color="#0B0F19" strokeWidth={2.2} />
          </Pressable>

          {etaMinutes !== null && status !== "DELIVERED" ? (
            <View className="flex-row items-center gap-2 px-4 h-11 rounded-full bg-obsidian shadow-sm">
              <Clock size={14} color="#FFFFFF" strokeWidth={2.2} />
              <Text className="font-bold text-sm text-surface">
                {etaMinutes} min away
              </Text>
            </View>
          ) : null}

          <Pressable
            onPress={handleShare}
            className="w-11 h-11 rounded-full bg-surface border border-surface-border items-center justify-center shadow-sm"
          >
            <Share2 size={17} color="#0B0F19" strokeWidth={2.2} />
          </Pressable>
        </SafeAreaView>
      </View>

      {/* Compact Bolt-style Bottom Sheet */}
      <SafeAreaView
        edges={["bottom"]}
        className="bg-surface rounded-t-3xl border-t border-surface-border px-6 pt-5 pb-4 -mt-6"
      >
        {/* Drag Handle */}
        <View className="w-10 h-1 rounded-full bg-surface-border self-center mb-4" />

        {/* Status + Distance Row */}
        <View className="flex-row items-center justify-between mb-1">
          <Text className="font-medium text-xs uppercase tracking-wider text-slate-secondary">
            {trackingCode ? `Order ${trackingCode}` : "Live dispatch"}
          </Text>
          {distanceKm !== null && status !== "DELIVERED" ? (
            <View className="flex-row items-center gap-1">
              <Navigation size={12} color="#059669" strokeWidth={2.2} />
              <Text className="font-semibold text-xs text-emerald-brand">
                {distanceKm.toFixed(1)} km {typeof heading === "number" ? "· Live GPS" : ""}
              </Text>
            </View>
          ) : null}
        </View>

        <Text className="font-bold text-xl tracking-tight text-obsidian">
          {STATUS_LABELS[status] ?? "In progress"}
        </Text>

        {/* Pickup PIN Bar */}
        {pickupPin ? (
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
      </SafeAreaView>
    </View>
  );
}