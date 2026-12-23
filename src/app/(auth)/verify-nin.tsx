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
import { ArrowLeft, LogOut, ShieldCheck } from "lucide-react-native";
import { api } from "@/lib/api";
import { getPostAuthRoute } from "@/lib/auth-routing";
import { useAuthStore, type UserProfile } from "@/store/auth.store";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { toast } from "@/lib/feedback";

export default function VerifyNinScreen() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const fetchMe = useAuthStore((s) => s.fetchMe);
  const signOut = useAuthStore((s) => s.signOut);

  const role = String(user?.role ?? "SENDER").toUpperCase();
  const isRider = role === "RIDER";
  const isFleetOwner = role === "FLEET_OWNER";
  const isCourierOrFleet = isRider || isFleetOwner;
  const alreadyVerified = user?.kyc_tier === 2;

  const [nin, setNin] = useState("");
  const [isBusiness, setIsBusiness] = useState(!isCourierOrFleet);
  const [submitting, setSubmitting] = useState(false);

  const handleNinChange = (value: string) => {
    setNin(value.replace(/\D/g, "").slice(0, 11));
  };

  const navigateNext = (profile?: UserProfile | null) => {
    router.replace(getPostAuthRoute(profile ?? user));
  };

  const handleSignOut = async () => {
    await signOut();
    router.replace("/(auth)/onboarding");
  };

  const handleSubmit = async () => {
    if (!/^\d{11}$/.test(nin)) {
      toast.warning("Invalid NIN", "Please enter a valid 11-digit NIN.");
      return;
    }

    setSubmitting(true);
    try {
      await api.post("/auth/kyc/tier2", {
        nin,
        isBusiness: isCourierOrFleet ? false : isBusiness,
      });

      const refreshed = await fetchMe();

      Alert.alert(
        "Identity verified",
        isRider
          ? "Your NIN is verified. Next, register your vehicle and license."
          : isFleetOwner
            ? "Your NIN has been verified for your fleet account."
            : isBusiness
              ? "Your account has been upgraded to Tier 2 Merchant."
              : "Your account has been upgraded to Tier 2.",
        [
          {
            text: "Continue",
            onPress: () => navigateNext(refreshed),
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
      toast.error("Verification failed", apiMessage);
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
          <View className="flex-row items-center justify-between mb-6">
            <View className="flex-row items-center gap-3">
              {!isCourierOrFleet || alreadyVerified ? (
                <Pressable
                  onPress={() =>
                    router.canGoBack() ? router.back() : navigateNext()
                  }
                  className="w-10 h-10 rounded-full border border-surface-border bg-surface-subtle items-center justify-center"
                >
                  <ArrowLeft size={18} color="#0B0F19" />
                </Pressable>
              ) : null}
              <Text className="font-bold text-xl tracking-tight text-obsidian">
                Verify your NIN
              </Text>
            </View>

            {isCourierOrFleet && !alreadyVerified ? (
              <Pressable
                onPress={handleSignOut}
                hitSlop={10}
                className="flex-row items-center gap-1.5 px-3 py-2 rounded-full border border-surface-border bg-surface-subtle"
              >
                <LogOut size={14} color="#0B0F19" />
                <Text className="font-medium text-xs text-obsidian">
                  Sign out
                </Text>
              </Pressable>
            ) : null}
          </View>

          {alreadyVerified ? (
            <View className="p-5 rounded-2xl border border-surface-border bg-surface-subtle gap-4">
              <View className="flex-row items-center gap-3">
                <View className="w-10 h-10 rounded-full bg-surface border border-surface-border items-center justify-center">
                  <ShieldCheck size={20} color="#059669" />
                </View>
                <View className="flex-1">
                  <Text className="font-semibold text-base text-obsidian">
                    NIN verified
                  </Text>
                  <Text className="font-sans text-xs text-slate-secondary mt-0.5">
                    {user?.full_name ?? "Your identity"} is already confirmed.
                  </Text>
                </View>
              </View>
              <Button label="Continue" onPress={() => navigateNext()} />
            </View>
          ) : (
            <>
              {/* Info Card */}
              <View className="flex-row items-start gap-3 p-4 rounded-2xl border border-surface-border bg-surface-subtle mb-6">
                <View className="w-9 h-9 rounded-full bg-surface border border-surface-border items-center justify-center mt-0.5">
                  <ShieldCheck size={18} color="#059669" />
                </View>
                <View className="flex-1">
                  <Text className="font-semibold text-sm text-obsidian">
                    {isRider
                      ? "Required courier identity check"
                      : isFleetOwner
                        ? "Fleet owner identity check"
                        : "Upgrade to Tier 2"}
                  </Text>
                  <Text className="font-sans text-xs text-slate-secondary mt-1 leading-5">
                    {isCourierOrFleet
                      ? "To keep customer packages safe, your 11-digit NIN must match both your first and last name."
                      : "Enter your 11-digit National Identification Number to unlock higher limits and Pay-on-Delivery escrow."}
                  </Text>
                </View>
              </View>

              {/* Name being matched */}
              {user?.full_name ? (
                <View className="p-3.5 rounded-xl border border-surface-border bg-surface mb-5">
                  <Text className="font-sans text-[11px] uppercase tracking-wider text-slate-secondary">
                    Must match NIMC record for
                  </Text>
                  <Text className="font-semibold text-[15px] text-obsidian mt-1">
                    {user.full_name}
                  </Text>
                </View>
              ) : null}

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

                {!isCourierOrFleet ? (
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
                ) : null}
              </View>

              <Button
                label={isCourierOrFleet ? "Verify identity" : "Verify and upgrade"}
                loading={submitting}
                onPress={handleSubmit}
                disabled={nin.length !== 11 || submitting}
              />
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}