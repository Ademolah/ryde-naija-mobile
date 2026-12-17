import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ArrowLeft, Star } from "lucide-react-native";
import { api } from "@/lib/api";
import { getSocket } from "@/lib/socket";
import { Button } from "@/components/ui/Button";

interface IncomingBid {
  bidId: string;
  deliveryId: string;
  riderId: string;
  riderName: string;
  riderRating: number;
  offeredFee: number;
  etaMinutes: number;
  expiresAt: string;
}

export default function BiddingScreen() {
  const router = useRouter();
  const { id, trackingCode } = useLocalSearchParams<{
    id: string;
    trackingCode?: string;
  }>();

  const [bids, setBids] = useState<IncomingBid[]>([]);
  const [acceptingId, setAcceptingId] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;

    const connect = async () => {
      const socket = await getSocket();
      socket.emit("delivery:room:join", id);

      socket.on("delivery:bid:received", (payload: IncomingBid) => {
        if (!mounted || payload.deliveryId !== id) return;
        setBids((prev) => {
          const filtered = prev.filter((b) => b.bidId !== payload.bidId);
          return [payload, ...filtered];
        });
      });
    };

    void connect();
    return () => {
      mounted = false;
    };
  }, [id]);

  const handleAccept = async (bidId: string) => {
  setAcceptingId(bidId);
  try {
    const res = await api.post(
      `/dispatch/deliveries/${id}/bids/${bidId}/accept`,
      {},
      {
        headers: {
          "Idempotency-Key": `accept-${bidId}-${Date.now()}`,
        },
      }
    );
    const accepted = res.data.data;
    Alert.alert("Rider assigned", "Your rider is on the way to pickup.");
    router.replace({
      pathname: "/(sender)/track/[id]",
      params: {
        id,
        trackingCode: trackingCode ?? accepted?.tracking_code,
        pickupPin: accepted?.pickup_pin,
      },
    });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Could not accept this offer.";
    Alert.alert("Offer unavailable", message);
  } finally {
    setAcceptingId(null);
  }
};

  return (
    <SafeAreaView className="flex-1 bg-surface">
      <ScrollView
        showsVerticalScrollIndicator={false}
        className="px-6 pt-4"
        contentContainerStyle={{ paddingBottom: 32 }}
      >
        <View className="flex-row items-center gap-3 mb-6">
          <Pressable
            onPress={() => router.replace("/(sender)/home")}
            className="w-10 h-10 rounded-full border border-surface-border bg-surface-subtle items-center justify-center"
          >
            <ArrowLeft size={18} color="#0B0F19" />
          </Pressable>
          <View>
            <Text className="font-bold text-xl tracking-tight text-obsidian">
              Matching riders
            </Text>
            {trackingCode ? (
              <Text className="font-sans text-xs text-slate-secondary">
                Order {trackingCode}
              </Text>
            ) : null}
          </View>
        </View>

        {bids.length === 0 ? (
          <View className="rounded-2xl border border-surface-border bg-surface-subtle p-8 items-center mt-4">
            <ActivityIndicator size="small" color="#0B0F19" />
            <Text className="font-semibold text-base text-obsidian mt-4">
              Contacting nearby riders
            </Text>
            <Text className="font-sans text-xs text-slate-secondary text-center mt-1.5 leading-5">
              Offers from verified riders near your pickup point will appear here automatically.
            </Text>
          </View>
        ) : (
          <View className="gap-3">
            {bids.map((bid) => (
              <View
                key={bid.bidId}
                className="p-4 rounded-2xl border border-surface-border bg-surface"
              >
                <View className="flex-row items-center justify-between mb-3">
                  <View>
                    <Text className="font-semibold text-base text-obsidian">
                      {bid.riderName}
                    </Text>
                    <View className="flex-row items-center gap-1 mt-0.5">
                      <Star size={12} color="#0B0F19" fill="#0B0F19" />
                      <Text className="font-medium text-xs text-slate-secondary">
                        {bid.riderRating.toFixed(1)} · {bid.etaMinutes} min away
                      </Text>
                    </View>
                  </View>
                  <Text className="font-bold text-xl text-obsidian">
                    ₦{bid.offeredFee.toLocaleString("en-NG")}
                  </Text>
                </View>

                <Button
                  label="Accept offer"
                  loading={acceptingId === bid.bidId}
                  onPress={() => handleAccept(bid.bidId)}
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