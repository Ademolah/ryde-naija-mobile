import { Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import {
  ChevronRight,
  CreditCard,
  LogOut,
  ShieldCheck,
  User,
} from "lucide-react-native";
import { useAuthStore } from "@/store/auth.store";

export default function SenderSettingsScreen() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const signOut = useAuthStore((s) => s.signOut);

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
        <Text className="font-bold text-2xl tracking-tight text-obsidian mb-6">
          Settings
        </Text>

        {/* Account Summary */}
        <View className="flex-row items-center gap-3.5 p-4 rounded-2xl border border-surface-border bg-surface-subtle mb-6">
          <View className="w-12 h-12 rounded-full bg-obsidian items-center justify-center">
            <User size={20} color="#FFFFFF" strokeWidth={2} />
          </View>
          <View className="flex-1">
            <Text className="font-bold text-base text-obsidian">
              {user?.full_name ?? "Rydenaija User"}
            </Text>
            <Text className="font-sans text-xs text-slate-secondary mt-0.5">
              {user?.email ?? user?.phone_number ?? ""}
            </Text>
          </View>
        </View>

        {/* Account Actions */}
        <Text className="font-semibold text-xs uppercase tracking-wider text-slate-secondary mb-3">
          Account
        </Text>
        <View className="rounded-2xl border border-surface-border overflow-hidden mb-6">
          <Pressable
            onPress={() => router.push("/(auth)/verify-nin")}
            className="flex-row items-center justify-between px-4 py-4 bg-surface active:bg-surface-subtle"
          >
            <View className="flex-row items-center gap-3 flex-1">
              <View className="w-9 h-9 rounded-full bg-surface-subtle border border-surface-border items-center justify-center">
                <ShieldCheck
                  size={17}
                  color={user?.kyc_tier === 2 ? "#059669" : "#0B0F19"}
                />
              </View>
              <View className="flex-1">
                <Text className="font-medium text-sm text-obsidian">
                  Identity verification (NIN)
                </Text>
                <Text className="font-sans text-xs text-slate-secondary mt-0.5">
                  {user?.kyc_tier === 2
                    ? "Verified Tier 2 Business Account"
                    : "Upgrade to Tier 2 Merchant"}
                </Text>
              </View>
            </View>
            <ChevronRight size={17} color="#94A3B8" />
          </Pressable>

          <View className="flex-row items-center justify-between px-4 py-4 bg-surface border-t border-surface-border">
            <View className="flex-row items-center gap-3 flex-1">
              <View className="w-9 h-9 rounded-full bg-surface-subtle border border-surface-border items-center justify-center">
                <CreditCard size={17} color="#0B0F19" />
              </View>
              <View className="flex-1">
                <Text className="font-medium text-sm text-obsidian">
                  Payments
                </Text>
                <Text className="font-sans text-xs text-slate-secondary mt-0.5">
                  Pay per delivery securely via Paystack
                </Text>
              </View>
            </View>
          </View>
        </View>

        {/* Sign Out */}
        <Pressable
          onPress={handleSignOut}
          className="flex-row items-center justify-center gap-2 py-4 rounded-2xl border border-surface-border bg-surface-subtle active:opacity-80"
        >
          <LogOut size={17} color="#DC2626" strokeWidth={2} />
          <Text className="font-semibold text-sm text-red-600">Sign out</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}