import { Platform } from "react-native";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import Constants from "expo-constants";
import { api } from "@/lib/api";
import { useChatStore } from "@/store/chat.store";

export const DISPATCH_CHANNEL_ID = "dispatch-alerts";
export const CHAT_CHANNEL_ID = "chat-messages";

// Confirm sender route group in the find command at the bottom before Batch 4
export const RIDER_CHAT_PATHNAME = "/(rider)/chat/[deliveryId]";
export const SENDER_CHAT_PATHNAME = "/(sender)/chat/[deliveryId]";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface NotificationTargetRoute {
  pathname: string;
  params: Record<string, string>;
}

let handlerConfigured = false;

/**
 * Installs foreground presentation rules once at app boot.
 * Suppresses banners/sounds only for the chat thread currently open on screen.
 */
export function configureNotificationHandler(): void {
  if (handlerConfigured) return;
  handlerConfigured = true;

  Notifications.setNotificationHandler({
    handleNotification: async (notification) => {
      const data = notification.request.content.data as
        | Record<string, unknown>
        | undefined;
      const type = typeof data?.type === "string" ? data.type : null;
      const deliveryId =
        typeof data?.deliveryId === "string" ? data.deliveryId : null;

      const activeChatId = useChatStore.getState().activeChatDeliveryId;
      if (
        type === "CHAT_MESSAGE" &&
        deliveryId &&
        activeChatId &&
        deliveryId === activeChatId
      ) {
        return {
          shouldShowBanner: false,
          shouldShowList: false,
          shouldPlaySound: false,
          shouldSetBadge: false,
        };
      }

      return {
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      };
    },
  });
}

async function ensureAndroidChannels(): Promise<void> {
  if (Platform.OS !== "android") return;

  try {
    await Notifications.setNotificationChannelAsync(DISPATCH_CHANNEL_ID, {
      name: "Dispatch Alerts",
      importance: Notifications.AndroidImportance.MAX,
    });
  } catch (err) {
    console.warn("[PUSH] Failed to set dispatch-alerts channel:", err);
  }

  try {
    await Notifications.setNotificationChannelAsync(CHAT_CHANNEL_ID, {
      name: "Chat Messages",
      importance: Notifications.AndroidImportance.HIGH,
    });
  } catch (err) {
    console.warn("[PUSH] Failed to set chat-messages channel:", err);
  }
}

export async function registerForPushNotificationsAsync(): Promise<string | null> {
  // Always configure Android channels before permission/token calls (Android 13+)
  await ensureAndroidChannels();

  if (!Device.isDevice) {
    console.log("[PUSH] Skipping: not a physical device.");
    return null;
  }

  const { status: existingStatus } = await Notifications.getPermissionsAsync();
  let finalStatus = existingStatus;

  if (existingStatus !== "granted") {
    const { status } = await Notifications.requestPermissionsAsync();
    finalStatus = status;
  }

  if (finalStatus !== "granted") {
    console.log("[PUSH] Permission not granted.");
    return null;
  }

  const projectId =
    Constants.expoConfig?.extra?.eas?.projectId ??
    Constants.easConfig?.projectId;

  if (!projectId) {
    console.warn("[PUSH] Missing EAS projectId in app config.");
    return null;
  }

  const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  console.log("[PUSH] Expo token:", token);

  await api.post("/auth/push-token", { expoPushToken: token });
  console.log("[PUSH] Saved token to backend.");

  return token;
}

export function resolveNotificationRoute(
  data: Record<string, unknown> | undefined,
  userRole: string | null | undefined
): NotificationTargetRoute | null {
  if (!data) return null;

  const type = typeof data.type === "string" ? data.type : null;
  const deliveryId =
    typeof data.deliveryId === "string" ? data.deliveryId : null;

  switch (type) {
    case "CHAT_MESSAGE": {
      if (!deliveryId || !UUID_PATTERN.test(deliveryId)) return null;
      if (userRole === "RIDER") {
        return { pathname: RIDER_CHAT_PATHNAME, params: { deliveryId } };
      }
      if (userRole === "SENDER" || userRole === "MERCHANT") {
        return { pathname: SENDER_CHAT_PATHNAME, params: { deliveryId } };
      }
      return null;
    }
    default:
      return null;
  }
}