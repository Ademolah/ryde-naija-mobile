import { useEffect } from "react";
import { View, Text, ActivityIndicator } from "react-native";
import { useRouter } from "expo-router";
import { Zap } from "lucide-react-native";
import { useAuthStore } from "@/store/auth.store";

export default function Index() {
  const router = useRouter();
  const fetchMe = useAuthStore((s) => s.fetchMe);

  useEffect(() => {
    let active = true;

    const bootstrap = async () => {
      const user = await fetchMe();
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
    <View className="flex-1 bg-surface items-center justify-center gap-4">
      <View className="w-12 h-12 rounded-2xl bg-obsidian items-center justify-center">
        <Zap size={22} color="#FFFFFF" strokeWidth={2.5} />
      </View>
      <Text className="font-bold text-xl tracking-tight text-obsidian">
        Rydenaija
      </Text>
      <ActivityIndicator size="small" color="#0B0F19" className="mt-2" />
    </View>
  );
}