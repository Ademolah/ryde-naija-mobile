import { useEffect, useState } from "react";
import { Pressable, ScrollView, Share, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ArrowLeft, Share2, ShieldCheck } from "lucide-react-native";
import { getSocket } from "@/lib/socket";
import { Button } from "@/components/ui/Button";
import { LiveMap, type Coordinate } from "@/components/LiveMap";

const STATUS_LABELS: Record<string, string> = {
  ASSIGNED: "Rider heading to pickup",
  RIDER_AT_PICKUP: "Rider arrived at pickup",
  PICKED_UP: "Package picked up",
  IN_TRANSIT: "On the way to drop-off",
  RIDER_AT_DROPOFF: "Rider arrived at destination",
  DELIVERED: "Delivered safely",
};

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

  // Matches the Lagos coordinates used in create-delivery.tsx
  const pickup: Coordinate = { lat: 6.4474, lng: 3.4723 };
  const dropoff: Coordinate = { lat: 6.5244, lng: 3.3792 };

  useEffect(() => {
    let active = true;

    const connect = async () => {
      const socket = await getSocket();
      socket.emit("delivery:room:join", id);

      socket.on(
        "delivery:courier_telemetry",
        (payload: { deliveryId: string; lat: number; lng: number }) => {
          if (!active || payload.deliveryId !== id) return;
          setRiderLocation({ lat: payload.lat, lng: payload.lng });
        }
      );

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

  const handleShare = async () => {
    await Share.share({
      message: `Track my Rydenaija delivery (${trackingCode ?? id}) live in the app.`,
    });
  };

  return (
    <SafeAreaView className="flex-1 bg-surface">
      <ScrollView
        showsVerticalScrollIndicator={false}
        className="px-6 pt-4"
        contentContainerStyle={{ paddingBottom: 32 }}
      >
        {/* Top Bar */}
        <View className="flex-row items-center justify-between mb-5">
          <View className="flex-row items-center gap-3">
            <Pressable
              onPress={() => router.replace("/(sender)/home")}
              className="w-10 h-10 rounded-full border border-surface-border bg-surface-subtle items-center justify-center"
            >
              <ArrowLeft size={18} color="#0B0F19" />
            </Pressable>
            <View>
              <Text className="font-bold text-xl tracking-tight text-obsidian">
                Live tracking
              </Text>
              {trackingCode ? (
                <Text className="font-sans text-xs text-slate-secondary">
                  Order {trackingCode}
                </Text>
              ) : null}
            </View>
          </View>
          <Pressable
            onPress={handleShare}
            className="w-10 h-10 rounded-full border border-surface-border bg-surface-subtle items-center justify-center"
          >
            <Share2 size={16} color="#0B0F19" strokeWidth={2} />
          </Pressable>
        </View>

        {/* Interactive Map */}
        <LiveMap
          pickup={pickup}
          dropoff={dropoff}
          riderLocation={riderLocation}
          height={340}
        />

        {/* Status Card */}
        <View className="mt-5 p-5 rounded-2xl border border-surface-border bg-surface-subtle">
          <Text className="font-medium text-xs uppercase tracking-wider text-slate-secondary">
            Current status
          </Text>
          <Text className="font-bold text-lg text-obsidian mt-1">
            {STATUS_LABELS[status] ?? "In progress"}
          </Text>

          {pickupPin ? (
            <View className="mt-4 pt-4 border-t border-surface-border flex-row items-center justify-between">
              <View className="flex-row items-center gap-2">
                <ShieldCheck size={16} color="#059669" />
                <Text className="font-medium text-sm text-obsidian">
                  Pickup PIN
                </Text>
              </View>
              <Text className="font-bold text-xl tracking-[4px] text-obsidian">
                {pickupPin}
              </Text>
            </View>
          ) : null}
        </View>

        <Button
          label="Back to home"
          variant="secondary"
          onPress={() => router.replace("/(sender)/home")}
          className="mt-5"
        />
      </ScrollView>
    </SafeAreaView>
  );
}