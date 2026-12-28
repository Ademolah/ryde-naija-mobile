import "../../global.css";
import { useEffect, useRef, useState } from "react";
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
import {
  configureNotificationHandler,
  registerForPushNotificationsAsync,
} from "@/lib/notifications";
import { useNotificationRouting } from "@/hooks/useNotificationRouting";

const MIN_SPLASH_MS = 1800;

configureNotificationHandler();

SplashScreen.preventAutoHideAsync().catch(() => {});
SplashScreen.setOptions({
  duration: 400,
  fade: true,
});

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
  });
  const [minSplashDone, setMinSplashDone] = useState(false);

  const userId = useAuthStore((s) => s.user?.id ?? null);
  const registeredUserIdRef = useRef<string | null>(null);
  const fontsReady = Boolean(fontsLoaded || fontError);
  const appReady = fontsReady && minSplashDone;

  useNotificationRouting(appReady);

  useEffect(() => {
    const timer = setTimeout(() => setMinSplashDone(true), MIN_SPLASH_MS);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (appReady) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [appReady]);

  useEffect(() => {
    if (!fontsReady) return;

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
  }, [userId, fontsReady]);

  if (!appReady) {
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
        }}>
          <Stack.Screen name="support" options={{ animation: "slide_from_right" }} />
        </Stack>
      <FeedbackHost />
    </>
  );
}