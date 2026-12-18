import { useEffect, useRef } from "react";
import { Animated, Easing, StatusBar, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { ArrowUpRight } from "lucide-react-native";
import { useAuthStore } from "@/store/auth.store";

export default function Index() {
  const router = useRouter();
  const fetchMe = useAuthStore((s) => s.fetchMe);

  const logoOpacity = useRef(new Animated.Value(0)).current;
  const logoScale = useRef(new Animated.Value(0.92)).current;
  const textOpacity = useRef(new Animated.Value(0)).current;
  const textTranslateY = useRef(new Animated.Value(8)).current;

  useEffect(() => {
    Animated.sequence([
      Animated.parallel([
        Animated.timing(logoOpacity, {
          toValue: 1,
          duration: 420,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(logoScale, {
          toValue: 1,
          duration: 480,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]),
      Animated.parallel([
        Animated.timing(textOpacity, {
          toValue: 1,
          duration: 360,
          useNativeDriver: true,
        }),
        Animated.timing(textTranslateY, {
          toValue: 0,
          duration: 360,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]),
    ]).start();
  }, [logoOpacity, logoScale, textOpacity, textTranslateY]);

  useEffect(() => {
    let active = true;

    const bootstrap = async () => {
      const [user] = await Promise.all([
        fetchMe(),
        // Brief floor so the brand mark animates cleanly instead of flashing
        new Promise((resolve) => setTimeout(resolve, 900)),
      ]);

      if (!active) return;

      if (!user) {
        router.replace("/(auth)/onboarding");
      } else if (user.role === "RIDER") {
        router.replace("/(rider)/radar");
      } else {
        router.replace("/(sender)/home");
      }
    };

    void bootstrap();
    return () => {
      active = false;
    };
  }, [fetchMe, router]);

  return (
    <View className="flex-1 bg-obsidian items-center justify-between px-8 py-14">
      <StatusBar barStyle="light-content" />

      {/* Top spacer for balanced optical centering */}
      <View />

      {/* Center Brand Mark (Placeholder Logo) */}
      <View className="items-center">
        <Animated.View
          style={{
            opacity: logoOpacity,
            transform: [{ scale: logoScale }],
          }}
          className="w-[72px] h-[72px] rounded-[20px] bg-surface items-center justify-center mb-6"
        >
          <View className="flex-row items-center">
            <Text className="font-bold text-[26px] tracking-tighter text-obsidian">
              R
            </Text>
            <ArrowUpRight size={18} color="#0B0F19" strokeWidth={3} style={{ marginLeft: -2, marginTop: -8 }} />
          </View>
        </Animated.View>

        <Animated.View
          style={{
            opacity: textOpacity,
            transform: [{ translateY: textTranslateY }],
          }}
          className="items-center"
        >
          <Text className="font-bold text-[28px] tracking-tight text-surface">
            Rydenaija
          </Text>
          <Text className="font-sans text-[13px] tracking-widest uppercase text-surface/50 mt-1.5">
            Courier Dispatch
          </Text>
        </Animated.View>
      </View>

      {/* Minimal Bottom Footer */}
      <Animated.View style={{ opacity: textOpacity }} className="items-center">
        <Text className="font-sans text-[11px] tracking-wider uppercase text-surface/35">
          Lagos · Abuja · Port Harcourt
        </Text>
      </Animated.View>
    </View>
  );
}