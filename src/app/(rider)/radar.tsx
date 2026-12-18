import { useEffect, useState } from "react";
import {
  Alert,
  Pressable,
  ScrollView,
  Switch,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import * as Location from "expo-location";
import { LogOut, MapPin, Navigation } from "lucide-react-native";
import { api } from "@/lib/api";
import { getSocket } from "@/lib/socket";
import { useAuthStore } from "@/store/auth.store";
import { Button } from "@/components/ui/Button";

type CityCode = "LOS" | "ABV" | "PHC";
type VehicleClass = "BIKE" | "MINI_VAN" | "TRUCK";

interface DeliveryRequest {
  deliveryId: string;
  trackingCode: string;
  deliveryMode: "EXPRESS" | "SMART_BATCH";
  pickupAddress: string;
  dropoffAddress: string;
  distanceKm: number;
  senderOfferFee: number;
  fairbandFloor: number;
  fairbandCeiling: number;
}

export default function RiderRadarScreen() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const signOut = useAuthStore((s) => s.signOut);

  // Pull city/vehicle from the rider profile when available; fall back safely
  const riderMeta = user as
    | (typeof user & {
        city_code?: CityCode;
        vehicle_class?: VehicleClass;
        rider_profile?: { city_code?: CityCode; vehicle_class?: VehicleClass };
      })
    | null;

  const cityCode: CityCode =
    riderMeta?.city_code ?? riderMeta?.rider_profile?.city_code ?? "LOS";
  const vehicleClass: VehicleClass =
    riderMeta?.vehicle_class ?? riderMeta?.rider_profile?.vehicle_class ?? "BIKE";

  const [isOnline, setIsOnline] = useState(false);
  const [requests, setRequests] = useState<DeliveryRequest[]>([]);
  const [biddingId, setBiddingId] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    let locationTimer: ReturnType<typeof setInterval> | null = null;

    const syncSocket = async () => {
      const socket = await getSocket();
      if (!mounted) return;

      socket.emit("courier:status:toggle", {
        isOnline,
        cityCode,
      });

      socket.off("delivery:new_request");
      socket.on("delivery:new_request", (payload: DeliveryRequest) => {
        if (!mounted) return;
        setRequests((prev) => [
          payload,
          ...prev.filter((r) => r.deliveryId !== payload.deliveryId),
        ]);
      });

      socket.off("delivery:assigned");
      socket.on("delivery:assigned", (payload: { deliveryId: string }) => {
        if (!mounted) return;
        router.push({
          pathname: "/(rider)/active-trip/[id]",
          params: { id: payload.deliveryId },
        });
      });

      if (isOnline) {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (!mounted || status !== "granted") return;

        const emitGps = async () => {
          if (!mounted) return;
          try {
            const loc = await Location.getCurrentPositionAsync({
              accuracy: Location.Accuracy.Balanced,
            });
            if (!mounted) return;

            socket.emit("courier:location:update", {
              cityCode,
              lat: loc.coords.latitude,
              lng: loc.coords.longitude,
              vehicleClass,
            });
          } catch {
            // Ignore transient GPS read errors while polling
          }
        };

        void emitGps();
        if (mounted) {
          locationTimer = setInterval(() => void emitGps(), 4000);
        }
      }
    };

    void syncSocket();

    return () => {
      mounted = false;
      if (locationTimer) {
        clearInterval(locationTimer);
        locationTimer = null;
      }
    };
  }, [isOnline, cityCode, vehicleClass, router]);

  const handleAcceptOffer = async (req: DeliveryRequest) => {
    setBiddingId(req.deliveryId);
    try {
      await api.post(`/dispatch/deliveries/${req.deliveryId}/bids`, {
        offeredFee: req.senderOfferFee,
        etaMinutes: 12,
      });
      Alert.alert("Offer sent", "Waiting for the sender to confirm.");
      setRequests((prev) => prev.filter((r) => r.deliveryId !== req.deliveryId));
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Could not send offer.";
      Alert.alert("Unavailable", message);
    } finally {
      setBiddingId(null);
    }
  };

  const handleSignOut = async () => {
    await signOut();
    router.replace("/(auth)/onboarding");
  };

  return (
    <SafeAreaView className="flex-1 bg-surface">
      <ScrollView
        showsVerticalScrollIndicator={false}
        className="px-6 pt-4"
        contentContainerStyle={{ paddingBottom: 32 }}
      >
        {/* Top Row */}
        <View className="flex-row items-center justify-between mb-6">
          <View>
            <Text className="font-sans text-xs text-slate-secondary">
              {user?.full_name ?? "Rider"} · {cityCode} · {vehicleClass.replace("_", " ")}
            </Text>
            <Text className="font-bold text-2xl tracking-tight text-obsidian">
              Available jobs
            </Text>
          </View>
          <Pressable
            onPress={handleSignOut}
            className="w-10 h-10 rounded-full border border-surface-border bg-surface-subtle items-center justify-center"
          >
            <LogOut size={17} color="#0B0F19" strokeWidth={1.9} />
          </Pressable>
        </View>

        {/* Online Toggle Card */}
        <View className="flex-row items-center justify-between p-4 rounded-2xl border border-surface-border bg-surface-subtle mb-6">
          <View>
            <Text className="font-semibold text-base text-obsidian">
              {isOnline ? "You're online" : "You're offline"}
            </Text>
            <Text className="font-sans text-xs text-slate-secondary mt-0.5">
              {isOnline
                ? "Receiving delivery requests near you"
                : "Go online to start seeing jobs"}
            </Text>
          </View>
          <Switch
            value={isOnline}
            onValueChange={setIsOnline}
            trackColor={{ false: "#CBD5E1", true: "#059669" }}
            thumbColor="#FFFFFF"
          />
        </View>

        {/* Job Feed */}
        {requests.length === 0 ? (
          <View className="rounded-2xl border border-surface-border bg-surface-subtle p-8 items-center">
            <Navigation size={20} color="#64748B" strokeWidth={1.8} />
            <Text className="font-semibold text-sm text-obsidian mt-3">
              {isOnline ? "Waiting for nearby requests" : "Switch online for jobs"}
            </Text>
            <Text className="font-sans text-xs text-slate-secondary text-center mt-1 leading-5">
              New delivery requests around your location will appear here instantly.
            </Text>
          </View>
        ) : (
          <View className="gap-3">
            {requests.map((req) => (
              <View
                key={req.deliveryId}
                className="p-4 rounded-2xl border border-surface-border bg-surface"
              >
                <View className="flex-row items-center justify-between mb-3">
                  <Text className="font-medium text-xs text-slate-secondary">
                    {req.trackingCode} · {req.distanceKm} km
                  </Text>
                  <Text className="font-bold text-xl text-obsidian">
                    ₦{req.senderOfferFee.toLocaleString("en-NG")}
                  </Text>
                </View>

                <View className="gap-2 mb-4">
                  <View className="flex-row items-center gap-2">
                    <MapPin size={14} color="#059669" />
                    <Text
                      numberOfLines={1}
                      className="font-medium text-sm text-obsidian flex-1"
                    >
                      {req.pickupAddress}
                    </Text>
                  </View>
                  <View className="flex-row items-center gap-2">
                    <MapPin size={14} color="#0B0F19" />
                    <Text
                      numberOfLines={1}
                      className="font-sans text-sm text-slate-secondary flex-1"
                    >
                      {req.dropoffAddress}
                    </Text>
                  </View>
                </View>

                <Button
                  label="Accept offer"
                  loading={biddingId === req.deliveryId}
                  onPress={() => handleAcceptOffer(req)}
                  className="h-12 rounded-xl"
                />
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}