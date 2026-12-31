import "react-native-url-polyfill/auto";
import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import { createClient } from "@supabase/supabase-js";

const isNative = Platform.OS === "ios" || Platform.OS === "android";
const iosSecureStoreOptions =
  Platform.OS === "ios"
    ? { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }
    : undefined;

const ExpoSecureStoreAdapter = {
  getItem: async (key: string): Promise<string | null> => {
    if (isNative) return SecureStore.getItemAsync(key, iosSecureStoreOptions);
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage.getItem(key);
    }
    return null;
  },
  setItem: async (key: string, value: string): Promise<void> => {
    if (isNative) {
      await SecureStore.setItemAsync(key, value, iosSecureStoreOptions);
      return;
    }
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(key, value);
    }
  },
  removeItem: async (key: string): Promise<void> => {
    if (isNative) {
      await SecureStore.deleteItemAsync(key, iosSecureStoreOptions);
      return;
    }
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.removeItem(key);
    }
  },
};

const supabaseUrl = (process.env.EXPO_PUBLIC_SUPABASE_URL ?? "").trim();
const supabaseKey = (process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "").trim();

if (!__DEV__) {
  if (!supabaseUrl.startsWith("https://")) {
    throw new Error("EXPO_PUBLIC_SUPABASE_URL must be an https:// URL in release builds");
  }
  if (!supabaseKey) {
    throw new Error("EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY is required in release builds");
  }
}

export const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: {
    storage: ExpoSecureStoreAdapter,
    autoRefreshToken: isNative,
    persistSession: true,
    detectSessionInUrl: false,
  },
});
