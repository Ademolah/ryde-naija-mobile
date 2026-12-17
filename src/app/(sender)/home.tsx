import { useEffect, useRef } from "react";
import { Animated, Easing, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import {
  ArrowUpRight,
  Bike,
  Car,
  LogOut,
  MapPin,
  Package,
  Truck,
} from "lucide-react-native";
import { useAuthStore } from "@/store/auth.store";
import { Button } from "@/components/ui/Button";

const VEHICLES = [
  { key: "BIKE", label: "Bike", desc: "Documents & small parcels", icon: Bike },
  { key: "MINI_VAN", label: "Van", desc: "Boxes & fragile items", icon: Car },
  { key: "TRUCK", label: "Truck", desc: "Bulk & heavy loads", icon: Truck },
] as const;

export default function SenderHomeScreen() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const wallet = useAuthStore((s) => s.wallet);
  const signOut = useAuthStore((s) => s.signOut);

  const fadeAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(12)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 450,
        useNativeDriver: true,
      }),
      Animated.timing(slideAnim, {
        toValue: 0,
        duration: 450,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();
  }, [fadeAnim, slideAnim]);

  const firstName = user?.full_name?.split(" ")[0] ?? "there";
  const balance = Number(wallet?.available_balance ?? 0).toLocaleString("en-NG", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  const handleSignOut = async () => {
    await signOut();
    router.replace("/(auth)/onboarding");
  };

  return (
    <SafeAreaView className="flex-1 bg-surface">
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 32 }}
        className="px-6 pt-4"
      >
        {/* Header */}
        <View className="flex-row items-center justify-between mb-7">
          <View>
            <Text className="font-sans text-sm text-slate-secondary">
              Welcome back
            </Text>
            <Text className="font-bold text-2xl tracking-tight text-obsidian">
              {firstName}
            </Text>
          </View>
          <Pressable
            onPress={handleSignOut}
            className="w-10 h-10 rounded-full border border-surface-border items-center justify-center bg-surface-subtle"
          >
            <LogOut size={17} color="#0B0F19" strokeWidth={1.9} />
          </Pressable>
        </View>

        <Animated.View
          style={{
            opacity: fadeAnim,
            transform: [{ translateY: slideAnim }],
          }}
        >
          {/* Minimal Wallet Card */}
          <View className="bg-obsidian rounded-3xl p-5 mb-6">
            <Text className="font-medium text-xs text-surface/65 uppercase tracking-wider">
              Wallet balance
            </Text>
            <Text className="font-bold text-3xl text-surface mt-1.5 tracking-tight">
              ₦{balance}
            </Text>
            <View className="flex-row items-center justify-between mt-5 pt-4 border-t border-surface/10">
              <Text className="font-sans text-xs text-surface/70">
                {user?.kyc_tier === 2 ? "Verified Business Account" : "Standard Account"}
              </Text>
              <Pressable
                onPress={() => router.push("/(sender)/wallet")}
                className="flex-row items-center gap-1"
              >
                <Text className="font-semibold text-xs text-surface">
                  View wallet
                </Text>
                <ArrowUpRight size={14} color="#FFFFFF" />
              </Pressable>
            </View>
          </View>

          {/* Primary Action Bar */}
          <Pressable
            onPress={() => router.push("/(sender)/create-delivery")}
            className="flex-row items-center gap-3.5 p-4 rounded-2xl bg-surface-subtle border border-surface-border mb-7"
          >
            <View className="w-11 h-11 rounded-xl bg-surface border border-surface-border items-center justify-center">
              <MapPin size={19} color="#0B0F19" strokeWidth={2} />
            </View>
            <View className="flex-1">
              <Text className="font-semibold text-[15px] text-obsidian">
                Send a package
              </Text>
              <Text className="font-sans text-xs text-slate-secondary mt-0.5">
                Enter pickup & drop-off addresses
              </Text>
            </View>
            <ArrowUpRight size={18} color="#64748B" />
          </Pressable>

          {/* Vehicle Quick Select */}
          <Text className="font-semibold text-xs uppercase tracking-wider text-slate-secondary mb-3">
            Choose a ride size
          </Text>
          <View className="flex-row gap-3 mb-7">
            {VEHICLES.map((item) => {
              const Icon = item.icon;
              return (
                <Pressable
                  key={item.key}
                  onPress={() =>
                    router.push({
                      pathname: "/(sender)/create-delivery",
                      params: { vehicleClass: item.key },
                    })
                  }
                  className="flex-1 p-3.5 rounded-2xl bg-surface border border-surface-border active:bg-surface-subtle"
                >
                  <Icon size={20} color="#0B0F19" strokeWidth={1.8} />
                  <Text className="font-semibold text-sm text-obsidian mt-3">
                    {item.label}
                  </Text>
                  <Text className="font-sans text-[11px] text-slate-secondary mt-0.5 leading-4">
                    {item.desc}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* Empty Recent Deliveries State */}
          <Text className="font-semibold text-xs uppercase tracking-wider text-slate-secondary mb-3">
            Recent deliveries
          </Text>
          <View className="rounded-2xl border border-surface-border bg-surface-subtle p-6 items-center">
            <View className="w-11 h-11 rounded-full bg-surface border border-surface-border items-center justify-center mb-3">
              <Package size={18} color="#64748B" strokeWidth={1.8} />
            </View>
            <Text className="font-semibold text-sm text-obsidian">
              No active deliveries yet
            </Text>
            <Text className="font-sans text-xs text-slate-secondary text-center mt-1 mb-4">
              Book your first dispatch to track riders live from pickup to doorstep.
            </Text>
            <Button
              label="Book a delivery"
              variant="secondary"
              onPress={() => router.push("/(sender)/create-delivery")}
              className="h-11 px-5 rounded-xl"
            />
          </View>
        </Animated.View>
      </ScrollView>
    </SafeAreaView>
  );
}