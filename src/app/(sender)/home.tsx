import { useEffect, useRef } from "react";
import { Animated, Easing, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import {
  ArrowRight,
  Bike,
  Car,
  LogOut,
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
  const signOut = useAuthStore((s) => s.signOut);

  const fadeAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(12)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 400,
        useNativeDriver: true,
      }),
      Animated.timing(slideAnim, {
        toValue: 0,
        duration: 400,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();
  }, [fadeAnim, slideAnim]);

  const firstName = user?.full_name?.split(" ")[0] ?? "there";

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
        {/* Minimal Header */}
        <View className="flex-row items-center justify-between mb-10">
          <View>
            <Text className="font-sans text-xs uppercase tracking-widest text-slate-secondary">
              Lagos Dispatch
            </Text>
            <Text className="font-bold text-2xl tracking-tight text-obsidian mt-0.5">
              {firstName}
            </Text>
          </View>
          <Pressable
            onPress={handleSignOut}
            hitSlop={10}
            className="w-10 h-10 rounded-full border border-surface-border items-center justify-center bg-surface"
          >
            <LogOut size={17} color="#0B0F19" strokeWidth={1.8} />
          </Pressable>
        </View>

        <Animated.View
          style={{
            opacity: fadeAnim,
            transform: [{ translateY: slideAnim }],
          }}
        >
          {/* Editorial Headline — No Cards, No Pills, No Dots */}
          <Text className="font-bold text-[32px] leading-[38px] tracking-tight text-obsidian mb-2.5">
            Where are we sending today?
          </Text>
          <Text className="font-sans text-[15px] leading-[22px] text-slate-secondary mb-7">
            Upfront rider offers. Verified PIN handover. Live tracking from pickup to doorstep.
          </Text>

          {/* Primary Bold CTA */}
          <Pressable
            onPress={() => router.push("/(sender)/create-delivery")}
            className="flex-row items-center justify-between h-16 px-6 rounded-2xl bg-obsidian mb-10 active:opacity-90"
          >
            <Text className="font-bold text-base text-surface tracking-tight">
              Send a package
            </Text>
            <ArrowRight size={20} color="#FFFFFF" strokeWidth={2.2} />
          </Pressable>

          {/* Hairline Vehicle Selector */}
          <Text className="font-semibold text-xs uppercase tracking-widest text-slate-secondary mb-3.5">
            Vehicle size
          </Text>
          <View className="flex-row gap-3 mb-10">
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
                  className="flex-1 p-4 rounded-2xl bg-surface border border-surface-border active:bg-surface-subtle"
                >
                  <Icon size={20} color="#0B0F19" strokeWidth={1.7} />
                  <Text className="font-semibold text-sm text-obsidian mt-3.5">
                    {item.label}
                  </Text>
                  <Text className="font-sans text-[11px] text-slate-secondary mt-0.5 leading-4">
                    {item.desc}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* Clean Hairline Recent Deliveries */}
          <Text className="font-semibold text-xs uppercase tracking-widest text-slate-secondary mb-3.5">
            Recent deliveries
          </Text>
          <View className="rounded-2xl border border-surface-border bg-surface p-6 items-center">
            <Package size={20} color="#94A3B8" strokeWidth={1.6} />
            <Text className="font-semibold text-sm text-obsidian mt-3">
              No active deliveries
            </Text>
            <Text className="font-sans text-xs text-slate-secondary text-center mt-1 mb-5 leading-5">
              Your ongoing and completed shipments will appear here.
            </Text>
            <Button
              label="Book a delivery"
              variant="secondary"
              onPress={() => router.push("/(sender)/create-delivery")}
              className="h-11 px-6 rounded-xl"
            />
          </View>
        </Animated.View>
      </ScrollView>
    </SafeAreaView>
  );
}