import { useEffect, useRef, useState } from "react";
import {
  Animated,
  Dimensions,
  Easing,
  Image,
  Pressable,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import { ArrowRight, Bike, Package } from "lucide-react-native";
import { Button } from "@/components/ui/Button";

type SelectedRole = "SENDER" | "RIDER";

const { height: SCREEN_HEIGHT } = Dimensions.get("window");

// Option A (Recommended): Drop a real high-res dispatch bike photo into
// rydenaija-mobile/assets/images/courier-hero.jpg and uncomment this line:
// const HERO_IMAGE = require("../../assets/images/courier-hero.jpg");

// Option B (Fallback): Direct Pexels CDN photo of a city delivery rider
const HERO_IMAGE = {
  uri: "https://images.pexels.com/photos/4393426/pexels-photo-4393426.jpeg?auto=compress&cs=tinysrgb&w=1200",
};

export default function OnboardingScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [role, setRole] = useState<SelectedRole>("SENDER");
  const [imageLoaded, setImageLoaded] = useState(false);

  // Guaranteed 60fps native-driver entrance animations
  const imageScale = useRef(new Animated.Value(1.06)).current;
  const titleOpacity = useRef(new Animated.Value(0)).current;
  const titleY = useRef(new Animated.Value(18)).current;
  const subtitleOpacity = useRef(new Animated.Value(0)).current;
  const subtitleY = useRef(new Animated.Value(14)).current;
  const controlsOpacity = useRef(new Animated.Value(0)).current;
  const controlsY = useRef(new Animated.Value(16)).current;

  useEffect(() => {
    Animated.stagger(90, [
      Animated.timing(imageScale, {
        toValue: 1,
        duration: 800,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.parallel([
        Animated.timing(titleOpacity, {
          toValue: 1,
          duration: 500,
          useNativeDriver: true,
        }),
        Animated.timing(titleY, {
          toValue: 0,
          duration: 500,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]),
      Animated.parallel([
        Animated.timing(subtitleOpacity, {
          toValue: 1,
          duration: 450,
          useNativeDriver: true,
        }),
        Animated.timing(subtitleY, {
          toValue: 0,
          duration: 450,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]),
      Animated.parallel([
        Animated.timing(controlsOpacity, {
          toValue: 1,
          duration: 450,
          useNativeDriver: true,
        }),
        Animated.timing(controlsY, {
          toValue: 0,
          duration: 450,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]),
    ]).start();
  }, [
    controlsOpacity,
    controlsY,
    imageScale,
    subtitleOpacity,
    subtitleY,
    titleOpacity,
    titleY,
  ]);

  const selectRole = (next: SelectedRole) => {
    void Haptics.selectionAsync();
    setRole(next);
  };

  const handleContinue = () => {
    router.push({
      pathname: "/(auth)/login",
      params: { role },
    });
  };

  return (
    <View className="flex-1 bg-surface">
      {/* Full-Bleed Top Editorial Photo */}
      <View
        style={{ height: SCREEN_HEIGHT * 0.44 }}
        className="w-full overflow-hidden bg-obsidian"
      >
        <Animated.Image
          source={HERO_IMAGE}
          onLoad={() => setImageLoaded(true)}
          style={{
            width: "100%",
            height: "100%",
            transform: [{ scale: imageScale }],
            opacity: imageLoaded ? 1 : 0.3,
          }}
          resizeMode="cover"
        />

        {/* Minimal Wordmark Anchored Top-Left (No Badges/Blobs) */}
        <View
          style={{ top: insets.top + 14 }}
          className="absolute left-6 flex-row items-center gap-2.5"
        >
          <View className="w-8 h-8 rounded-lg bg-surface items-center justify-center">
            <Text className="font-bold text-obsidian text-sm">R</Text>
          </View>
          <Text className="font-bold text-lg tracking-tight text-surface">
            Rydenaija
          </Text>
        </View>
      </View>

      {/* Clean White Bottom Sheet Surface */}
      <View
        style={{ paddingBottom: Math.max(insets.bottom, 20) }}
        className="flex-1 bg-surface -mt-6 rounded-t-[28px] px-6 pt-7 justify-between"
      >
        <View>
          {/* Animated Headline */}
          <Animated.View
            style={{
              opacity: titleOpacity,
              transform: [{ translateY: titleY }],
            }}
          >
            <Text className="font-bold text-[30px] leading-[36px] tracking-tight text-obsidian">
              Move anything across town, reliably.
            </Text>
          </Animated.View>

          {/* Animated Subcopy */}
          <Animated.View
            style={{
              opacity: subtitleOpacity,
              transform: [{ translateY: subtitleY }],
            }}
            className="mt-2.5"
          >
            <Text className="font-sans text-[15px] leading-[22px] text-slate-secondary">
              Send parcels across Lagos, Abuja, and Port Harcourt with upfront pricing and live map tracking.
            </Text>
          </Animated.View>

          {/* Clean Hairline Role Selector */}
          <Animated.View
            style={{
              opacity: controlsOpacity,
              transform: [{ translateY: controlsY }],
            }}
            className="mt-6 gap-2.5"
          >
            <Pressable
              onPress={() => selectRole("SENDER")}
              className={`px-4 py-3.5 rounded-2xl border flex-row items-center justify-between ${
                role === "SENDER"
                  ? "bg-obsidian border-obsidian"
                  : "bg-surface border-surface-border"
              }`}
            >
              <View className="flex-row items-center gap-3.5 flex-1">
                <Package
                  size={20}
                  color={role === "SENDER" ? "#FFFFFF" : "#0B0F19"}
                  strokeWidth={1.9}
                />
                <View className="flex-1">
                  <Text
                    className={`font-semibold text-[15px] ${
                      role === "SENDER" ? "text-surface" : "text-obsidian"
                    }`}
                  >
                    Send a package
                  </Text>
                  <Text
                    className={`font-sans text-xs mt-0.5 ${
                      role === "SENDER"
                        ? "text-surface/70"
                        : "text-slate-secondary"
                    }`}
                  >
                    Personal items & online orders
                  </Text>
                </View>
              </View>
              <View
                className={`w-5 h-5 rounded-full border-2 items-center justify-center ${
                  role === "SENDER" ? "border-surface" : "border-surface-border"
                }`}
              >
                {role === "SENDER" ? (
                  <View className="w-2.5 h-2.5 rounded-full bg-surface" />
                ) : null}
              </View>
            </Pressable>

            <Pressable
              onPress={() => selectRole("RIDER")}
              className={`px-4 py-3.5 rounded-2xl border flex-row items-center justify-between ${
                role === "RIDER"
                  ? "bg-obsidian border-obsidian"
                  : "bg-surface border-surface-border"
              }`}
            >
              <View className="flex-row items-center gap-3.5 flex-1">
                <Bike
                  size={20}
                  color={role === "RIDER" ? "#FFFFFF" : "#0B0F19"}
                  strokeWidth={1.9}
                />
                <View className="flex-1">
                  <Text
                    className={`font-semibold text-[15px] ${
                      role === "RIDER" ? "text-surface" : "text-obsidian"
                    }`}
                  >
                    Deliver & earn
                  </Text>
                  <Text
                    className={`font-sans text-xs mt-0.5 ${
                      role === "RIDER"
                        ? "text-surface/70"
                        : "text-slate-secondary"
                    }`}
                  >
                    Bikes, vans, and fleet partners
                  </Text>
                </View>
              </View>
              <View
                className={`w-5 h-5 rounded-full border-2 items-center justify-center ${
                  role === "RIDER" ? "border-surface" : "border-surface-border"
                }`}
              >
                {role === "RIDER" ? (
                  <View className="w-2.5 h-2.5 rounded-full bg-surface" />
                ) : null}
              </View>
            </Pressable>
          </Animated.View>
        </View>

        {/* Bottom CTA */}
        <Animated.View
          style={{
            opacity: controlsOpacity,
            transform: [{ translateY: controlsY }],
          }}
          className="pt-4"
        >
          <Button
            label={role === "SENDER" ? "Get started" : "Join as a rider"}
            onPress={handleContinue}
            rightIcon={<ArrowRight size={18} color="#FFFFFF" strokeWidth={2.2} />}
          />
        </Animated.View>
      </View>
    </View>
  );
}