import { useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Switch,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { ArrowLeft, ShieldCheck } from "lucide-react-native";
import { api } from "@/lib/api";
import { useAuthStore } from "@/store/auth.store";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";

export default function VerifyNinScreen() {
  const router = useRouter();
  const fetchMe = useAuthStore((s) => s.fetchMe);

  const [nin, setNin] = useState("");
  const [isBusiness, setIsBusiness] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const handleNinChange = (value: string) => {
    // Keep digits only and cap at 11 characters to match backend validation
    const digitsOnly = value.replace(/\D/g, "").slice(0, 11);
    setNin(digitsOnly);
  };

  const handleSubmit = async () => {
    if (!/^\d{11}$/.test(nin)) {
      Alert.alert("Invalid NIN", "Please enter a valid 11-digit NIN.");
      return;
    }

    setSubmitting(true);
    try {
      await api.post("/auth/kyc/tier2", {
        nin,
        isBusiness,
      });

      if (fetchMe) {
        await fetchMe();
      }

      Alert.alert(
        "Verification complete",
        isBusiness
          ? "Your account has been upgraded to Tier 2 Merchant."
          : "Your account has been upgraded to Tier 2.",
        [
          {
            text: "Continue",
            onPress: () => router.replace("/(sender)/home"),
          },
        ]
      );
    } catch (err: unknown) {
      const apiMessage =
        (err as { response?: { data?: { message?: string } } })?.response?.data
          ?.message ??
        (err instanceof Error
          ? err.message
          : "Could not verify your NIN. Please try again.");
      Alert.alert("Verification failed", apiMessage);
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
              Verify your NIN
            </Text>
          </View>

          {/* Info Card */}
          <View className="flex-row items-start gap-3 p-4 rounded-2xl border border-surface-border bg-surface-subtle mb-6">
            <View className="w-9 h-9 rounded-full bg-surface border border-surface-border items-center justify-center mt-0.5">
              <ShieldCheck size={18} color="#059669" />
            </View>
            <View className="flex-1">
              <Text className="font-semibold text-sm text-obsidian">
                Upgrade to Tier 2
              </Text>
              <Text className="font-sans text-xs text-slate-secondary mt-1 leading-5">
                Enter your 11-digit National Identification Number to unlock
                higher limits and verified merchant features.
              </Text>
            </View>
          </View>

          {/* Form */}
          <View className="gap-5 mb-8">
            <View>
              <Input
                label="National Identification Number (NIN)"
                value={nin}
                onChangeText={handleNinChange}
                placeholder="12345678901"
                keyboardType="number-pad"
                maxLength={11}
              />
              <Text className="font-sans text-xs text-slate-secondary mt-1.5">
                {nin.length}/11 digits
              </Text>
            </View>

            <View className="flex-row items-center justify-between p-4 rounded-2xl border border-surface-border bg-surface-subtle">
              <View className="flex-1 pr-3">
                <Text className="font-semibold text-sm text-obsidian">
                  Business / Merchant account
                </Text>
                <Text className="font-sans text-xs text-slate-secondary mt-0.5">
                  Turn on if you send packages for a store or business
                </Text>
              </View>
              <Switch
                value={isBusiness}
                onValueChange={setIsBusiness}
                trackColor={{ false: "#CBD5E1", true: "#059669" }}
                thumbColor="#FFFFFF"
              />
            </View>
          </View>

          <Button
            label="Verify and upgrade"
            loading={submitting}
            onPress={handleSubmit}
            disabled={nin.length !== 11 || submitting}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}