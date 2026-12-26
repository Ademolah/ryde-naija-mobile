import { useEffect } from "react";
import { AppState, Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { MessageSquare } from "lucide-react-native";
import { fetchChatSummary } from "@/lib/chat-api";
import {
  RIDER_CHAT_PATHNAME,
  SENDER_CHAT_PATHNAME,
} from "@/lib/notifications";
import { getSocket } from "@/lib/socket";
import { useAuthStore } from "@/store/auth.store";
import { useChatStore } from "@/store/chat.store";
import type { ChatClosedEvent, DeliveryChatMessage } from "@/types/chat";

interface ChatActionButtonProps {
  deliveryId: string;
  role: "RIDER" | "SENDER";
  /** Use "dark" on obsidian bottom sheets, "light" on white cards/headers */
  variant?: "light" | "dark";
  label?: string;
}

export function ChatActionButton({
  deliveryId,
  role,
  variant = "light",
  label,
}: ChatActionButtonProps) {
  const router = useRouter();
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const unreadCount = useChatStore(
    (s) => s.unreadByDelivery[deliveryId] ?? 0
  );
  const setUnreadCount = useChatStore((s) => s.setUnreadCount);
  const incrementUnread = useChatStore((s) => s.incrementUnread);
  const markDeliveryClosed = useChatStore((s) => s.markDeliveryClosed);

  useEffect(() => {
    if (!deliveryId || !userId) return;
    let mounted = true;
    let activeSocket: Awaited<ReturnType<typeof getSocket>> | null = null;

    const syncSummary = async () => {
      try {
        const summary = await fetchChatSummary(deliveryId);
        if (!mounted) return;
        setUnreadCount(deliveryId, summary.unreadCount);
        if (summary.chatState === "CLOSED") {
          markDeliveryClosed({
            deliveryId,
            status: summary.status,
            closedAt: summary.closedAt ?? new Date().toISOString(),
            reason:
              summary.status === "CANCELLED"
                ? "Delivery cancelled · Chat is now closed."
                : summary.status === "DISPUTED"
                  ? "Order under review · Chat is read-only."
                  : "Delivery completed · Chat is now closed.",
          });
        }
      } catch {
        // Non-blocking badge sync
      }
    };

    const onMessage = (msg: DeliveryChatMessage) => {
      if (!mounted || msg.deliveryId !== deliveryId) return;
      if (msg.senderRole === "SYSTEM" || msg.senderId === userId) return;
      if (useChatStore.getState().activeChatDeliveryId === deliveryId) return;
      incrementUnread(deliveryId);
    };

    const onClosed = (event: ChatClosedEvent) => {
      if (!mounted || event.deliveryId !== deliveryId) return;
      markDeliveryClosed(event);
    };

    const onConnect = () => {
      if (mounted) void syncSummary();
    };

    const appStateSub = AppState.addEventListener("change", (state) => {
      if (state === "active" && mounted) {
        void syncSummary();
      }
    });

    void syncSummary();

    const attachSocket = async () => {
      const socket = await getSocket();
      if (!mounted) return;
      activeSocket = socket;
      socket.on("chat:message", onMessage);
      socket.on("chat:closed", onClosed);
      socket.on("connect", onConnect);
    };

    void attachSocket();

    return () => {
      mounted = false;
      appStateSub.remove();
      if (activeSocket) {
        activeSocket.off("chat:message", onMessage);
        activeSocket.off("chat:closed", onClosed);
        activeSocket.off("connect", onConnect);
      }
    };
  }, [deliveryId, userId, setUnreadCount, incrementUnread, markDeliveryClosed]);

  const handleOpenChat = () => {
    const pathname =
      role === "RIDER" ? RIDER_CHAT_PATHNAME : SENDER_CHAT_PATHNAME;
    router.push({
      pathname,
      params: { deliveryId },
    } as never);
  };

  const isDark = variant === "dark";
  const badgeText = unreadCount > 9 ? "9+" : String(unreadCount);

  return (
    <Pressable
      onPress={handleOpenChat}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={
        unreadCount > 0 ? `Open chat, ${unreadCount} unread` : "Open chat"
      }
      style={({ pressed }) => [
        label ? styles.pillBtn : styles.iconBtn,
        isDark ? styles.surfaceDark : styles.surfaceLight,
        pressed && styles.pressed,
      ]}
    >
      <MessageSquare
        size={18}
        color={isDark ? "#FFFFFF" : "#0B0F19"}
        strokeWidth={2.1}
      />
      {label ? (
        <Text style={[styles.label, isDark ? styles.labelDark : styles.labelLight]}>
          {label}
        </Text>
      ) : null}
      {unreadCount > 0 ? (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{badgeText}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  iconBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  pillBtn: {
    height: 44,
    paddingHorizontal: 14,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  surfaceLight: {
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  surfaceDark: {
    backgroundColor: "#1E293B",
    borderWidth: 1,
    borderColor: "#334155",
  },
  label: {
    fontSize: 13.5,
    fontWeight: "600",
  },
  labelLight: {
    color: "#0B0F19",
  },
  labelDark: {
    color: "#FFFFFF",
  },
  badge: {
    position: "absolute",
    top: -4,
    right: -4,
    minWidth: 19,
    height: 19,
    borderRadius: 9.5,
    paddingHorizontal: 5,
    backgroundColor: "#059669",
    borderWidth: 2,
    borderColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  pressed: {
    opacity: 0.78,
  },
});