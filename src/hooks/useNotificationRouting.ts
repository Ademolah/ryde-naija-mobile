import { useEffect, useRef } from "react";
import { useRouter } from "expo-router";
import * as Notifications from "expo-notifications";
import { resolveNotificationRoute } from "@/lib/notifications";
import { useAuthStore } from "@/store/auth.store";
import { useChatStore } from "@/store/chat.store";
import { usePendingNotificationStore } from "@/store/pending-notification.store";

export function useNotificationRouting(isReady: boolean): void {
  const router = useRouter();
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const userRole = useAuthStore((s) => s.user?.role ?? null);
  const handledIdsRef = useRef<Set<string>>(new Set());

  // Wipe cached unread counts / closed flags when the user signs out
  useEffect(() => {
    if (!userId) {
      useChatStore.getState().reset();
      usePendingNotificationStore.getState().clearPendingRequestDeliveryId();
      handledIdsRef.current.clear();
    }
  }, [userId]);

  useEffect(() => {
    if (!isReady || !userId) return;

    const handleResponse = (
      response: Notifications.NotificationResponse | null | undefined
    ) => {
      if (!response) return;

      const identifier = response.notification.request.identifier;
      if (identifier && handledIdsRef.current.has(identifier)) return;

      const rawData = response.notification.request.content.data as
        | Record<string, unknown>
        | undefined;
      const target = resolveNotificationRoute(rawData, userRole);
      if (!target) return;

      if (identifier) {
        handledIdsRef.current.add(identifier);
      }

      const activeChatId = useChatStore.getState().activeChatDeliveryId;
      if (
        rawData?.type === "CHAT_MESSAGE" &&
        typeof rawData.deliveryId === "string" &&
        activeChatId === rawData.deliveryId
      ) {
        return;
      }

      if (rawData?.type === "NEW_REQUEST") {
        const targetDeliveryId =
          typeof target.params.deliveryId === "string"
            ? target.params.deliveryId
            : null;
        if (targetDeliveryId) {
          usePendingNotificationStore
            .getState()
            .setPendingRequestDeliveryId(targetDeliveryId);
        }
        router.navigate({
          pathname: target.pathname,
          params: target.params,
        } as never);
        return;
      }

      router.push({
        pathname: target.pathname,
        params: target.params,
      } as never);
    };

    // Cold-start tap check (sync API replacing deprecated getLastNotificationResponseAsync)
    handleResponse(Notifications.getLastNotificationResponse());

    // Warm / foreground / background taps
    const subscription =
      Notifications.addNotificationResponseReceivedListener(handleResponse);

    return () => {
      subscription.remove();
    };
  }, [isReady, userId, userRole, router]);
}