import { useEffect, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { api } from "@/lib/api";

export default function RiderEarningsScreen() {
  const [balance, setBalance] = useState(0);

  useEffect(() => {
    const load = async () => {
      try {
        const res = await api.get("/wallet/summary");
        setBalance(Number(res.data.data.wallet?.available_balance ?? 0));
      } catch {
        // Ignore transient network errors
      }
    };
    void load();
  }, []);

  return (
    <SafeAreaView className="flex-1 bg-surface">
      <ScrollView className="px-6 pt-4">
        <Text className="font-bold text-2xl tracking-tight text-obsidian mb-6">
          Earnings
        </Text>

        <View className="bg-obsidian rounded-3xl p-5 mb-5">
          <Text className="font-medium text-xs uppercase tracking-wider text-surface/65">
            Available balance
          </Text>
          <Text className="font-bold text-3xl text-surface mt-1.5 tracking-tight">
            ₦{balance.toLocaleString("en-NG", { minimumFractionDigits: 2 })}
          </Text>
        </View>

        <View className="rounded-2xl border border-surface-border bg-surface-subtle p-5">
          <Text className="font-semibold text-base text-obsidian">
            ₦3,500 daily fee cap
          </Text>
          <Text className="font-sans text-xs text-slate-secondary mt-1.5 leading-5">
            Once your daily platform fees reach ₦3,500, you keep 100% of every remaining delivery fee until midnight.
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}