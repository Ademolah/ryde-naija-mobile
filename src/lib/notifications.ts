import { Platform } from "react-native";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import Constants from "expo-constants";
import { api } from "@/lib/api";
import { useChatStore } from "@/store/chat.store";

export const RIDE_REQUEST_CHANNEL_ID = "ride-requests-v2";
export const RIDE_REQUEST_SOUND = "ride_request.wav";
export const DISPATCH_CHANNEL_ID = "dispatch-alerts-v2";
export const CHAT_CHANNEL_ID = "chat-messages";

// ~9.6s rhythmic pulse pattern for closed-app rider dispatch alerts
const RIDE_REQUEST_VIBRATION_PATTERN = [
  0, 600, 300, 600, 300, 600, 300, 600, 300, 600, 300, 600, 300, 600, 300, 600,
  300, 600, 300, 600, 300, 600,
];
// Matches Android double-buzz pattern in src/lib/offer-buzz.ts
const DISPATCH_VIBRATION_PATTERN = [0, 250, 120, 250];

// Confirm sender route group in the find command at the bottom before Batch 4
export const RIDER_CHAT_PATHNAME = "/(rider)/chat/[deliveryId]";
export const SENDER_CHAT_PATHNAME = "/(sender)/chat/[deliveryId]";
export const RIDER_RADAR_PATHNAME = "/(rider)/radar";
export const RIDER_ACTIVE_TRIP_PATHNAME = "/(rider)/active-trip/[id]";
export const SENDER_HOME_PATHNAME = "/(sender)/home";
export const SENDER_TRACK_PATHNAME = "/(sender)/track/[id]";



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
  void ensureAndroidChannels();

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
    await Notifications.deleteNotificationChannelAsync("ride-requests-v1").catch(() => {});
    await Notifications.setNotificationChannelAsync(RIDE_REQUEST_CHANNEL_ID, {
      name: "New Ride Requests",
      description: "Urgent alerts for nearby delivery requests",
      importance: Notifications.AndroidImportance.MAX,
      sound: RIDE_REQUEST_SOUND,
      enableVibrate: true,
      vibrationPattern: RIDE_REQUEST_VIBRATION_PATTERN,
      enableLights: true,
      lightColor: "#059669",
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      showBadge: true,
    });
  } catch (err) {
    console.warn("[PUSH] Failed to set ride-requests-v2 channel:", err);
  }

  try {
    await Notifications.setNotificationChannelAsync(DISPATCH_CHANNEL_ID, {
      name: "Dispatch Alerts",
      importance: Notifications.AndroidImportance.MAX,
      enableVibrate: true,
      vibrationPattern: DISPATCH_VIBRATION_PATTERN,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    });
  } catch (err) {
    console.warn("[PUSH] Failed to set dispatch-alerts-v2 channel:", err);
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
  if (__DEV__) console.log("[PUSH] Expo token:", token);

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
  const hasValidId = Boolean(deliveryId && UUID_PATTERN.test(deliveryId));
  const isRider = userRole === "RIDER";
  const isSender = userRole === "SENDER" || userRole === "MERCHANT";

  switch (type) {
    case "CHAT_MESSAGE": {
      if (!hasValidId || !deliveryId) return null;
      if (isRider) return { pathname: RIDER_CHAT_PATHNAME, params: { deliveryId } };
      if (isSender) return { pathname: SENDER_CHAT_PATHNAME, params: { deliveryId } };
      return null;
    }
    case "NEW_REQUEST":
      return isRider
        ? {
            pathname: RIDER_RADAR_PATHNAME,
            params: hasValidId && deliveryId ? { deliveryId } : {},
          }
        : null;
    case "DELIVERY_ASSIGNED":
      return isRider && hasValidId && deliveryId
        ? { pathname: RIDER_ACTIVE_TRIP_PATHNAME, params: { id: deliveryId } }
        : null;
    case "DELIVERY_CANCELLED":
      if (isRider) return { pathname: RIDER_RADAR_PATHNAME, params: {} };
      if (isSender) return { pathname: SENDER_HOME_PATHNAME, params: {} };
      return null;
    case "BID_RECEIVED":
    case "RIDER_APPROACHING":
    case "DELIVERY_STATUS_CHANGED":
    case "DELIVERY_DELIVERED":
      return isSender && hasValidId && deliveryId
        ? { pathname: SENDER_TRACK_PATHNAME, params: { id: deliveryId } }
        : isSender
          ? { pathname: SENDER_HOME_PATHNAME, params: {} }
          : null;
    default:
      return null;
  }
}