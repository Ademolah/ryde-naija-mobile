import "../../global.css";
import { useEffect, useRef } from "react";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import {
  useFonts,
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
} from "@expo-google-fonts/plus-jakarta-sans";
import * as SplashScreen from "expo-splash-screen";
import { FeedbackHost } from "@/components/ui/FeedbackHost";
import { useAuthStore } from "@/store/auth.store";
import { configureNotificationHandler,
   registerForPushNotificationsAsync } from "@/lib/notifications";

import { useNotificationRouting } from "@/hooks/useNotificationRouting";

configureNotificationHandler();

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
  });

  const userId = useAuthStore((s) => s.user?.id ?? null);
  const registeredUserIdRef = useRef<string | null>(null);
  useNotificationRouting(Boolean(fontsLoaded || fontError));

  useEffect(() => {
    if (fontsLoaded || fontError) {
      SplashScreen.hideAsync();
    }
  }, [fontsLoaded, fontError]);

  useEffect(() => {
    if (!fontsLoaded && !fontError) return;

    if (!userId) {
      registeredUserIdRef.current = null;
      return;
    }

    if (registeredUserIdRef.current === userId) return;
    registeredUserIdRef.current = userId;

    void registerForPushNotificationsAsync()
      .then((token) => {
        if (!token && registeredUserIdRef.current === userId) {
          registeredUserIdRef.current = null;
        }
      })
      .catch((err) => {
        if (registeredUserIdRef.current === userId) {
          registeredUserIdRef.current = null;
        }
        console.warn("[PUSH] Registration failed:", err);
      });
  }, [userId, fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) {
    return null;
  }

  return (
    <>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: "#FFFFFF" },
          animation: "fade_from_bottom",
        }}
      />
      <FeedbackHost />
    </>
  );
}