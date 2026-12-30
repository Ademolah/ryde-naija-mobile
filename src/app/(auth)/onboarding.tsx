import { useEffect, useRef, useState } from "react";
import {
  Animated,
  Dimensions,
  Easing,
  Image,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import { ArrowRight, Bike, Package, Truck } from "lucide-react-native";
import { Button } from "@/components/ui/Button";

type SelectedRole = "SENDER" | "RIDER" | "FLEET_OWNER";

const { height: SCREEN_HEIGHT } = Dimensions.get("window");

// Option A (Recommended): Drop a real high-res dispatch bike photo into
// senddly-mobile/assets/images/courier-hero.jpg and uncomment this line:
// const HERO_IMAGE = require("../../assets/images/courier-hero.jpg");

// Option B (Fallback): Direct Pexels CDN photo of a city delivery rider
//const HERO_IMAGE = {
  //uri: "https://images.pexels.com/photos/4393426/pexels-photo-4393426.jpeg?auto=compress&cs=tinysrgb&w=1200",
//};

const HERO_IMAGE = require("../../../assets/senddly2.jpeg");
const BRAND_LOGO = require("../../../assets/Senddly_icon.png");

const ROLE_OPTIONS: Array<{
  key: SelectedRole;
  title: string;
  desc: string;
  icon: typeof Package;
}> = [
  {
    key: "SENDER",
    title: "Send a package",
    desc: "Personal items & online orders",
    icon: Package,
  },
  {
    key: "RIDER",
    title: "Deliver & earn",
    desc: "Register your bike, van, or truck",
    icon: Bike,
  },
  {
    key: "FLEET_OWNER",
    title: "Manage a fleet",
    desc: "Multiple bikes, vans, trucks & riders",
    icon: Truck,
  },
];

export default function OnboardingScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [role, setRole] = useState<SelectedRole>("SENDER");
  const [imageLoaded, setImageLoaded] = useState(false);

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

  const ctaLabel =
    role === "SENDER"
      ? "Get started"
      : role === "RIDER"
        ? "Join as a rider"
        : "Register fleet";

  return (
    <View className="flex-1 bg-surface">
      {/* Top Editorial Photo */}
      <View
        style={{ height: SCREEN_HEIGHT * 0.34 }}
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

        <View
          style={{ top: insets.top + 14 }}
          className="absolute left-6 flex-row items-center gap-2.5"
        >
          <View
            style={{
              width: 34,
              height: 34,
              borderRadius: 9,
              backgroundColor: "#FFFFFF",
              alignItems: "center",
              justifyContent: "center",
              overflow: "hidden",
            }}
          >
            <Image
              source={BRAND_LOGO}
              style={{ width: 24, height: 24 }}
              resizeMode="contain"
              accessibilityLabel="Senddly logo"
            />
          </View>
          <Text className="font-bold text-lg tracking-tight text-surface">
            Senddly
          </Text>
        </View>
      </View>

      {/* Bottom Sheet Surface */}
      <View
        style={{ paddingBottom: Math.max(insets.bottom, 20) }}
        className="flex-1 bg-surface -mt-6 rounded-t-[28px] px-6 pt-6"
      >
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ flexGrow: 1, justifyContent: "space-between", paddingBottom: 8 }}
        >
          <View>
            <Animated.View
              style={{
                opacity: titleOpacity,
                transform: [{ translateY: titleY }],
              }}
            >
              <Text className="font-bold text-[28px] leading-[34px] tracking-tight text-obsidian">
                Move anything across town, reliably.
              </Text>
            </Animated.View>

            <Animated.View
              style={{
                opacity: subtitleOpacity,
                transform: [{ translateY: subtitleY }],
              }}
              className="mt-2"
            >
              <Text className="font-sans text-[14px] leading-[21px] text-slate-secondary">
                Send parcels across Lagos, Abuja, and Port Harcourt with upfront pricing and verified handover.
              </Text>
            </Animated.View>

            <Animated.View
              style={{
                opacity: controlsOpacity,
                transform: [{ translateY: controlsY }],
              }}
              className="mt-5 gap-2.5"
            >
              {ROLE_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const selected = role === opt.key;
                return (
                  <Pressable
                    key={opt.key}
                    onPress={() => selectRole(opt.key)}
                    className={`px-4 py-3 rounded-2xl border flex-row items-center justify-between ${
                      selected
                        ? "bg-obsidian border-obsidian"
                        : "bg-surface border-surface-border"
                    }`}
                  >
                    <View className="flex-row items-center gap-3.5 flex-1 pr-3">
                      <Icon
                        size={19}
                        color={selected ? "#FFFFFF" : "#0B0F19"}
                        strokeWidth={1.9}
                      />
                      <View className="flex-1">
                        <Text
                          className={`font-semibold text-[15px] ${
                            selected ? "text-surface" : "text-obsidian"
                          }`}
                        >
                          {opt.title}
                        </Text>
                        <Text
                          className={`font-sans text-xs mt-0.5 ${
                            selected
                              ? "text-surface/70"
                              : "text-slate-secondary"
                          }`}
                        >
                          {opt.desc}
                        </Text>
                      </View>
                    </View>
                    <View
                      className={`w-5 h-5 rounded-full border-2 items-center justify-center ${
                        selected ? "border-surface" : "border-surface-border"
                      }`}
                    >
                      {selected ? (
                        <View className="w-2.5 h-2.5 rounded-full bg-surface" />
                      ) : null}
                    </View>
                  </Pressable>
                );
              })}
            </Animated.View>
          </View>

          <Animated.View
            style={{
              opacity: controlsOpacity,
              transform: [{ translateY: controlsY }],
            }}
            className="pt-5"
          >
            <Button
              label={ctaLabel}
              onPress={handleContinue}
              rightIcon={<ArrowRight size={18} color="#FFFFFF" strokeWidth={2.2} />}
            />
          </Animated.View>
        </ScrollView>
      </View>
    </View>
  );
}