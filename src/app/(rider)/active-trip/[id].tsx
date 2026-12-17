import { useState } from "react";
import { Alert, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { api } from "@/lib/api";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";

export default function ActiveTripScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();

  const [step, setStep] = useState<"pickup" | "dropoff">("pickup");
  const [pin, setPin] = useState("");
  const [photoUrl, setPhotoUrl] = useState(
    "https://placehold.co/600x400/png?text=Proof"
  );
  const [loading, setLoading] = useState(false);

  const handleConfirm = async () => {
    if (pin.trim().length !== 4) {
      Alert.alert("Invalid PIN", "Enter the 4-digit code.");
      return;
    }

    setLoading(true);
    try {
      if (step === "pickup") {
        await api.post(`/dispatch/deliveries/${id}/pickup`, {
          pickupPin: pin.trim(),
          pickupPhotoUrl: photoUrl.trim(),
        });
        setPin("");
        setStep("dropoff");
        Alert.alert("Pickup confirmed", "Safe trip to the drop-off address.");
      } else {
        await api.post(
          `/dispatch/deliveries/${id}/dropoff`,
          {
            dropoffPin: pin.trim(),
            dropoffPhotoUrl: photoUrl.trim(),
          },
          {
            headers: {
              "Idempotency-Key": `dropoff-${id}-${Date.now()}`,
            },
          }
        );
        Alert.alert(
          "Delivery complete",
          "Your earnings have been added to your wallet."
        );
        router.replace("/(rider)/earnings");
      }
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Could not verify PIN.";
      Alert.alert("Verification failed", message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-surface">
      <ScrollView className="px-6 pt-6" keyboardShouldPersistTaps="handled">
        <Text className="font-bold text-2xl tracking-tight text-obsidian">
          {step === "pickup" ? "Confirm pickup" : "Confirm drop-off"}
        </Text>
        <Text className="font-sans text-sm text-slate-secondary mt-1.5 mb-8 leading-5">
          {step === "pickup"
            ? "Ask the sender for their 4-digit pickup code to begin the trip."
            : "Ask the recipient for their 4-digit delivery code to hand over the item."}
        </Text>

        <View className="gap-4 mb-8">
          <Input
            label={step === "pickup" ? "Pickup PIN" : "Delivery PIN"}
            placeholder="0000"
            value={pin}
            onChangeText={setPin}
            keyboardType="number-pad"
            maxLength={4}
          />
          <Input
            label="Photo proof link"
            value={photoUrl}
            onChangeText={setPhotoUrl}
            autoCapitalize="none"
          />
        </View>

        <Button
          label={
            step === "pickup" ? "Start delivery" : "Complete delivery"
          }
          loading={loading}
          onPress={handleConfirm}
        />
      </ScrollView>
    </SafeAreaView>
  );
}