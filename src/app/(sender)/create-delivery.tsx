import { useEffect, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import { ArrowLeft, Minus, Plus } from "lucide-react-native";
import { api } from "@/lib/api";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { isValidNigerianPhone, normalizeNigerianE164Input } from "@/lib/phone";
import { toast } from "@/lib/feedback";

type VehicleClass = "BIKE" | "MINI_VAN" | "TRUCK";
type DeliveryMode = "EXPRESS" | "SMART_BATCH";

interface PriceQuote {
  floor: number;
  recommended: number;
  ceiling: number;
}

export default function CreateDeliveryScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ vehicleClass?: VehicleClass }>();

  const [vehicleClass, setVehicleClass] = useState<VehicleClass>(
    params.vehicleClass ?? "BIKE"
  );
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>("EXPRESS");
  const [pickupAddress, setPickupAddress] = useState(
    "Admiralty Way, Lekki Phase 1, Lagos"
  );
  const [dropoffAddress, setDropoffAddress] = useState(
    "Allen Avenue, Ikeja, Lagos"
  );
  const [recipientName, setRecipientName] = useState("");
  const [recipientPhone, setRecipientPhone] = useState("+234");
  const [packageDescription, setPackageDescription] = useState("");
  const [distanceKm] = useState(12.5);

  const [quote, setQuote] = useState<PriceQuote | null>(null);
  const [offerFee, setOfferFee] = useState<number>(0);
  const [fetchingQuote, setFetchingQuote] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;

    const loadQuote = async () => {
      setFetchingQuote(true);
      try {
        const res = await api.post("/dispatch/quote", {
          cityCode: "LOS",
          vehicleClass,
          packageCategory: "STANDARD_PARCEL",
          deliveryMode,
          distanceKm,
        });
        if (!active) return;
        const data = res.data.data as PriceQuote;
        setQuote(data);
        setOfferFee(data.recommended);
      } catch (err) {
        console.log("QUOTE ERROR:", err);
        if (!active) return;
        setQuote(null);
      } finally {
        if (active) setFetchingQuote(false);
      }
    };

    void loadQuote();
    return () => {
      active = false;
    };
  }, [vehicleClass, deliveryMode, distanceKm]);

  const adjustOffer = (delta: number) => {
    if (!quote) return;
    void Haptics.selectionAsync();
    const next = Math.min(quote.ceiling, Math.max(quote.floor, offerFee + delta));
    setOfferFee(next);
  };

  const handleSubmit = async () => {
    if (!pickupAddress.trim() || !dropoffAddress.trim()) {
      toast.warning("Missing address", "Enter both pickup and drop-off addresses.");
      return;
    }
    if (recipientName.trim().length < 2 || !isValidNigerianPhone(recipientPhone)) {
      toast.info(
        "Recipient details",
        "Enter the recipient's name and a valid Nigerian phone number."
      );
      return;
    }
    if (!quote || offerFee <= 0) {
      toast.warning("Price unavailable", "Wait for your price estimate to load.");
      return;
    }

    setSubmitting(true);
    try {
      const idempotencyKey = `mob-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      const res = await api.post(
        "/dispatch/deliveries",
        {
          cityCode: "LOS",
          vehicleClass,
          packageCategory: "STANDARD_PARCEL",
          deliveryMode,
          packageDescription: packageDescription.trim() || undefined,
          distanceKm,
          senderOfferFee: offerFee,
          paymentMethod: "WALLET",
          isPod: false,
          pickupLat: 6.4474,
          pickupLng: 3.4723,
          dropoffLat: 6.5244,
          dropoffLng: 3.3792,
          pickupAddress: pickupAddress.trim(),
          dropoffAddress: dropoffAddress.trim(),
          recipientName: recipientName.trim(),
          recipientPhone: normalizeNigerianE164Input(recipientPhone),
        },
        {
          headers: {
            "Idempotency-Key": idempotencyKey,
          },
        }
      );

      const delivery = res.data.data;
      router.replace({
        pathname: "/(sender)/bidding/[id]",
        params: { id: delivery.id, trackingCode: delivery.tracking_code },
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Could not create delivery. Try again.";
      toast.error("Booking failed", message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-surface">
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        className="flex-1"
      >
        <ScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: 36 }}
          className="px-6 pt-4"
        >
          {/* Header */}
          <View className="flex-row items-center gap-3 mb-6">
            <Pressable
              onPress={() => router.back()}
              className="w-10 h-10 rounded-full border border-surface-border bg-surface-subtle items-center justify-center"
            >
              <ArrowLeft size={18} color="#0B0F19" />
            </Pressable>
            <Text className="font-bold text-xl tracking-tight text-obsidian">
              Send a package
            </Text>
          </View>

          {/* Addresses */}
          <View className="gap-4 mb-6">
            <Input
              label="Pickup address"
              value={pickupAddress}
              onChangeText={setPickupAddress}
              placeholder="Where should the rider pick up?"
            />
            <Input
              label="Drop-off address"
              value={dropoffAddress}
              onChangeText={setDropoffAddress}
              placeholder="Where is it going?"
            />
          </View>

          {/* Vehicle & Speed Toggles */}
          <Text className="font-medium text-sm text-obsidian mb-2">
            Vehicle size
          </Text>
          <View className="flex-row gap-2 mb-5">
            {(["BIKE", "MINI_VAN", "TRUCK"] as const).map((v) => (
              <Pressable
                key={v}
                onPress={() => setVehicleClass(v)}
                className={`flex-1 py-2.5 rounded-xl border items-center ${
                  vehicleClass === v
                    ? "bg-obsidian border-obsidian"
                    : "bg-surface border-surface-border"
                }`}
              >
                <Text
                  className={`font-semibold text-xs ${
                    vehicleClass === v ? "text-surface" : "text-obsidian"
                  }`}
                >
                  {v === "BIKE" ? "Bike" : v === "MINI_VAN" ? "Van" : "Truck"}
                </Text>
              </Pressable>
            ))}
          </View>

          <View className="flex-row bg-surface-subtle p-1 rounded-xl border border-surface-border mb-6">
            <Pressable
              onPress={() => setDeliveryMode("EXPRESS")}
              className={`flex-1 py-2.5 rounded-lg items-center ${
                deliveryMode === "EXPRESS"
                  ? "bg-surface border border-surface-border"
                  : ""
              }`}
            >
              <Text
                className={`font-semibold text-xs ${
                  deliveryMode === "EXPRESS" ? "text-obsidian" : "text-slate-secondary"
                }`}
              >
                Direct Express
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setDeliveryMode("SMART_BATCH")}
              className={`flex-1 py-2.5 rounded-lg items-center ${
                deliveryMode === "SMART_BATCH"
                  ? "bg-surface border border-surface-border"
                  : ""
              }`}
            >
              <Text
                className={`font-semibold text-xs ${
                  deliveryMode === "SMART_BATCH"
                    ? "text-obsidian"
                    : "text-slate-secondary"
                }`}
              >
                Save 25% · Shared
              </Text>
            </Pressable>
          </View>

          {/* Offer Price Stepper */}
          <View className="rounded-2xl border border-surface-border bg-surface-subtle p-4 mb-6">
            <Text className="font-medium text-xs text-slate-secondary text-center uppercase tracking-wider">
              Your offer
            </Text>
            <View className="flex-row items-center justify-between my-3">
              <Pressable
                onPress={() => adjustOffer(-100)}
                className="w-11 h-11 rounded-full bg-surface border border-surface-border items-center justify-center"
              >
                <Minus size={18} color="#0B0F19" />
              </Pressable>
              <Text className="font-bold text-3xl text-obsidian tracking-tight">
                {fetchingQuote ? "..." : `₦${offerFee.toLocaleString("en-NG")}`}
              </Text>
              <Pressable
                onPress={() => adjustOffer(100)}
                className="w-11 h-11 rounded-full bg-surface border border-surface-border items-center justify-center"
              >
                <Plus size={18} color="#0B0F19" />
              </Pressable>
            </View>
            {quote ? (
              <Text className="font-sans text-xs text-center text-slate-secondary">
                Recommended range: ₦{quote.floor.toLocaleString("en-NG")} – ₦
                {quote.ceiling.toLocaleString("en-NG")}
              </Text>
            ) : null}
          </View>

          {/* Recipient Details */}
          <View className="gap-4 mb-7">
            <Input
              label="Recipient name"
              value={recipientName}
              onChangeText={setRecipientName}
              placeholder="Who is receiving this package?"
              autoCapitalize="words"
            />
            <Input
              label="Recipient phone"
              value={recipientPhone}
              onChangeText={(t) => setRecipientPhone(normalizeNigerianE164Input(t))}
              placeholder="+2348098765432"
              keyboardType="phone-pad"
              maxLength={18}
            />
            <Input
              label="Item note (optional)"
              value={packageDescription}
              onChangeText={setPackageDescription}
              placeholder="e.g. Shoes in a sealed box"
            />
          </View>

          <Button
            label="Find a rider"
            loading={submitting}
            onPress={handleSubmit}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}