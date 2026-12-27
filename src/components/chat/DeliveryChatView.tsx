import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  type AppStateStatus,
  FlatList,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCheck,
  Lock,
  MessageSquare,
  Phone,
  RefreshCw,
  Send,
} from "lucide-react-native";
import {
  createClientMessageId,
  fetchDeliveryMessages,
  markDeliveryMessagesRead,
  sendDeliveryMessage,
} from "@/lib/chat-api";
import { toast } from "@/lib/feedback";
import { getSocket } from "@/lib/socket";
import { useAuthStore } from "@/store/auth.store";
import { useChatStore } from "@/store/chat.store";
import { getInitials } from "@/components/settings/SettingsPrimitives";
import type {
  ChatClosedEvent,
  ChatCounterparty,
  ChatReadEvent,
  ChatRoomJoinAck,
  ChatState,
  ChatTypingEvent,
  ChatViewerRole,
  DeliveryChatMessage,
} from "@/types/chat";

interface DeliveryChatViewProps {
  deliveryId: string;
}

const RIDER_QUICK_REPLIES = [
  "I'm at the gate",
  "2 mins away",
  "Please confirm landmark",
  "Can you come out?",
  "At pickup location",
];

const SENDER_QUICK_REPLIES = [
  "Coming down now",
  "Use the main entrance",
  "Leave with gate security",
  "Please call when close",
];

const TYPING_IDLE_MS = 2500;
const TYPING_THROTTLE_MS = 1800;
const REMOTE_TYPING_TIMEOUT_MS = 4200;
const GROUP_WINDOW_MS = 5 * 60 * 1000;

function extractErrorInfo(err: unknown): { code: string | null; message: string } {
  const data = (
    err as {
      response?: {
        data?: { code?: string; message?: string; error?: { message?: string } };
      };
    }
  )?.response?.data;

  const code = typeof data?.code === "string" ? data.code : null;
  if (typeof data?.message === "string" && data.message.trim()) {
    return { code, message: data.message };
  }
  if (typeof data?.error?.message === "string" && data.error.message.trim()) {
    return { code, message: data.error.message };
  }
  if (err instanceof Error && err.message) {
    return { code, message: err.message };
  }
  return { code, message: "Could not complete request. Please try again." };
}

function getClosedBannerText(status: string, customReason?: string | null): string {
  if (customReason?.trim()) return customReason.trim();
  if (status === "CANCELLED") return "Delivery cancelled · Chat is now closed.";
  if (status === "DISPUTED") return "Order under review · Chat is read-only.";
  return "Delivery completed · Chat is now closed.";
}

function formatMessageTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function getDayKey(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function formatDayLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();
  const todayKey = getDayKey(now.toISOString());
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const yesterdayKey = getDayKey(yesterday.toISOString());
  const targetKey = getDayKey(iso);

  if (targetKey === todayKey) return "Today";
  if (targetKey === yesterdayKey) return "Yesterday";
  return date.toLocaleDateString([], {
    month: "short",
    day: "numeric",
    ...(date.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
  });
}

function sortMessagesNewestFirst(list: DeliveryChatMessage[]): DeliveryChatMessage[] {
  return [...list].sort((a, b) => {
    const tA = Date.parse(a.createdAt) || 0;
    const tB = Date.parse(b.createdAt) || 0;
    if (tB !== tA) return tB - tA;
    return b.id.localeCompare(a.id);
  });
}

function mergeMessageList(
  current: DeliveryChatMessage[],
  incoming: DeliveryChatMessage[]
): DeliveryChatMessage[] {
  if (incoming.length === 0) return current;
  const next = [...current];

  for (const item of incoming) {
    const idx = next.findIndex(
      (m) =>
        m.id === item.id ||
        (Boolean(item.clientMessageId) &&
          m.clientMessageId === item.clientMessageId)
    );

    if (idx === -1) {
      next.push(item);
      continue;
    }

    const existing = next[idx];
    // Never overwrite a confirmed server row with a stale optimistic copy
    if (!existing.localStatus && item.localStatus) continue;

    next[idx] = {
      ...existing,
      ...item,
      readAt: item.readAt ?? existing.readAt,
      localStatus: item.localStatus,
    };
  }

  return sortMessagesNewestFirst(next);
}

export function DeliveryChatView({ deliveryId }: DeliveryChatViewProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const user = useAuthStore((s) => s.user);
  const setActiveChatDeliveryId = useChatStore((s) => s.setActiveChatDeliveryId);
  const clearUnread = useChatStore((s) => s.clearUnread);
  const markDeliveryClosed = useChatStore((s) => s.markDeliveryClosed);
  const cachedClosure = useChatStore((s) => s.closedByDelivery[deliveryId]);

  const listRef = useRef<FlatList<DeliveryChatMessage>>(null);
  const cursorRef = useRef<{ before: string; beforeId: string } | null>(null);
  const loadingMoreRef = useRef(false);
  const isMountedRef = useRef(true);
  const deliveryStatusRef = useRef("");
  const activeStateRef = useRef<{ canSend: boolean; viewerRole: ChatViewerRole | null }>({
    canSend: false,
    viewerRole: null,
  });
  const lastTypingEmitRef = useRef(0);
  const typingActiveRef = useRef(false);
  const typingIdleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const remoteTypingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const socketRef = useRef<Awaited<ReturnType<typeof getSocket>> | null>(null);
  const readDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [messages, setMessages] = useState<DeliveryChatMessage[]>([]);
  const [counterparty, setCounterparty] = useState<ChatCounterparty | null>(null);
  const [trackingCode, setTrackingCode] = useState("");
  const [deliveryStatus, setDeliveryStatus] = useState("");
  const [viewerRole, setViewerRole] = useState<ChatViewerRole | null>(null);
  const [chatState, setChatState] = useState<ChatState>(
    cachedClosure ? "CLOSED" : "OPEN"
  );
  const [canSend, setCanSend] = useState(!cachedClosure);
  const [closedReason, setClosedReason] = useState<string | null>(
    cachedClosure?.reason ?? null
  );

  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [isReconnecting, setIsReconnecting] = useState(false);
  const [remoteTyping, setRemoteTyping] = useState(false);
  const [draft, setDraft] = useState("");
  const [sendPressed, setSendPressed] = useState(false);
  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);
  const [failedAvatarUrl, setFailedAvatarUrl] = useState<string | null>(null);

  activeStateRef.current = { canSend, viewerRole };
  deliveryStatusRef.current = deliveryStatus;

  // Track active chat thread for foreground notification suppression
  useEffect(() => {
    isMountedRef.current = true;
    setActiveChatDeliveryId(deliveryId);
    clearUnread(deliveryId);

    return () => {
      isMountedRef.current = false;
      setActiveChatDeliveryId(null);
      if (typingIdleTimerRef.current) clearTimeout(typingIdleTimerRef.current);
      if (remoteTypingTimerRef.current) clearTimeout(remoteTypingTimerRef.current);
      if (readDebounceRef.current) clearTimeout(readDebounceRef.current);
    };
  }, [deliveryId, setActiveChatDeliveryId, clearUnread]);

  // Smooth bottom safe-area inset swap when software keyboard opens/closes
  useEffect(() => {
    const showEvent =
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent =
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";

    const showSub = Keyboard.addListener(showEvent, () => setIsKeyboardVisible(true));
    const hideSub = Keyboard.addListener(hideEvent, () => setIsKeyboardVisible(false));

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  // React to closures recorded elsewhere in the store without refetching the thread
  useEffect(() => {
    if (!cachedClosure) return;
    const wasCanSend = activeStateRef.current.canSend;
    setChatState("CLOSED");
    setCanSend(false);
    setDeliveryStatus((prev) => prev || cachedClosure.status);
    setClosedReason(getClosedBannerText(cachedClosure.status, cachedClosure.reason));
    setRemoteTyping(false);
    setCounterparty((prev) => (prev ? { ...prev, phoneNumber: null } : prev));
    if (wasCanSend) Keyboard.dismiss();
  }, [cachedClosure]);

  const applyClosedState = useCallback(
    (event: ChatClosedEvent) => {
      if (!isMountedRef.current) return;
      const wasCanSend = activeStateRef.current.canSend;
      const reasonText = getClosedBannerText(event.status, event.reason);
      setChatState("CLOSED");
      setCanSend(false);
      setDeliveryStatus(event.status);
      setClosedReason(reasonText);
      setRemoteTyping(false);
      setCounterparty((prev) => (prev ? { ...prev, phoneNumber: null } : prev));
      markDeliveryClosed({ ...event, reason: reasonText });
      if (wasCanSend) Keyboard.dismiss();
    },
    [markDeliveryClosed]
  );

  const scheduleMarkRead = useCallback(() => {
    if (activeStateRef.current.viewerRole === "ADMIN") return;
    if (readDebounceRef.current) clearTimeout(readDebounceRef.current);
    readDebounceRef.current = setTimeout(() => {
      void markDeliveryMessagesRead(deliveryId)
        .then(() => {
          if (isMountedRef.current) clearUnread(deliveryId);
        })
        .catch(() => {
          // Best-effort read sync; retries on next open/message
        });
    }, 220);
  }, [deliveryId, clearUnread]);

  const loadInitialThread = useCallback(
    async (silent = false) => {
      if (!silent) {
        setIsInitialLoading(true);
        setLoadError(null);
      }

      try {
        const res = await fetchDeliveryMessages(deliveryId, { limit: 30 });
        if (!isMountedRef.current) return;

        const existingClosure =
          useChatStore.getState().closedByDelivery[deliveryId];

        setTrackingCode(res.trackingCode);
        setDeliveryStatus(res.status);
        setViewerRole(res.viewerRole);
        setCounterparty(res.counterparty);

        const nextClosed =
          res.chatState === "CLOSED" || Boolean(existingClosure);
        setChatState(nextClosed ? "CLOSED" : res.chatState);
        setCanSend(nextClosed ? false : res.canSend);

        if (nextClosed) {
          const reasonText = getClosedBannerText(
            res.status,
            existingClosure?.reason ?? null
          );
          setClosedReason(reasonText);
          markDeliveryClosed({
            deliveryId: res.deliveryId,
            status: res.status,
            closedAt:
              res.closedAt ??
              existingClosure?.closedAt ??
              new Date().toISOString(),
            reason: reasonText,
          });
        } else {
          setClosedReason(null);
        }

        setMessages((prev) => {
          // Keep unsent local drafts intact during silent refreshes
          const pendingLocal = silent
            ? prev.filter(
                (m) => m.localStatus === "sending" || m.localStatus === "failed"
              )
            : [];
          return mergeMessageList(pendingLocal, res.messages);
        });

        if (!silent) {
          cursorRef.current = res.nextCursor;
          setHasMore(res.hasMore);
        } else if (!cursorRef.current && res.nextCursor) {
          cursorRef.current = res.nextCursor;
          setHasMore(res.hasMore);
        }

        clearUnread(deliveryId);
        if (res.unreadCount > 0 && res.viewerRole !== "ADMIN") {
          void markDeliveryMessagesRead(deliveryId).catch(() => undefined);
        }
      } catch (err) {
        if (!isMountedRef.current) return;
        if (!silent) {
          setLoadError(extractErrorInfo(err).message);
        }
      } finally {
        if (isMountedRef.current && !silent) {
          setIsInitialLoading(false);
        }
      }
    },
    [deliveryId, clearUnread, markDeliveryClosed]
  );

  useEffect(() => {
    void loadInitialThread(false);
  }, [loadInitialThread]);

  const emitTyping = useCallback(
    (isTyping: boolean) => {
      const socket = socketRef.current;
      if (!socket?.connected || !activeStateRef.current.canSend) return;

      const now = Date.now();
      if (
        isTyping &&
        typingActiveRef.current &&
        now - lastTypingEmitRef.current < TYPING_THROTTLE_MS
      ) {
        return;
      }

      typingActiveRef.current = isTyping;
      lastTypingEmitRef.current = isTyping ? now : 0;
      socket.emit("chat:typing", { deliveryId, isTyping });
    },
    [deliveryId]
  );

  // Socket room lifecycle + reconnect sync + AppState foreground sync
  useEffect(() => {
    let mounted = true;
    let activeSocket: Awaited<ReturnType<typeof getSocket>> | null = null;

    const joinChatRoom = (socket: Awaited<ReturnType<typeof getSocket>>) => {
      socket.emit("chat:room:join", deliveryId, (ack?: ChatRoomJoinAck) => {
        if (!mounted || !ack) return;
        if (ack.ok && ack.chatState === "CLOSED") {
          const wasCanSend = activeStateRef.current.canSend;
          setChatState("CLOSED");
          setCanSend(false);
          setClosedReason(
            (prev) => prev ?? getClosedBannerText(deliveryStatusRef.current)
          );
          if (wasCanSend) Keyboard.dismiss();
        }
      });
    };

    const onConnect = () => {
      if (!mounted || !activeSocket) return;
      setIsReconnecting(false);
      joinChatRoom(activeSocket);
      void loadInitialThread(true);
    };

    const onDisconnect = () => {
      if (!mounted) return;
      setIsReconnecting(true);
    };

    const onMessage = (incoming: DeliveryChatMessage) => {
      if (!mounted || incoming.deliveryId !== deliveryId) return;

      setMessages((prev) => mergeMessageList(prev, [incoming]));

      if (
        incoming.senderRole !== "SYSTEM" &&
        incoming.senderId !== user?.id
      ) {
        setRemoteTyping(false);
        if (remoteTypingTimerRef.current) {
          clearTimeout(remoteTypingTimerRef.current);
          remoteTypingTimerRef.current = null;
        }
        if (AppState.currentState === "active") {
          scheduleMarkRead();
        }
      }
    };

    const onRead = (event: ChatReadEvent) => {
      if (!mounted || event.deliveryId !== deliveryId) return;
      if (event.readByUserId === user?.id) return;

      setMessages((prev) =>
        prev.map((m) =>
          m.senderId === user?.id && m.senderRole !== "SYSTEM" && !m.readAt
            ? { ...m, readAt: event.readAt }
            : m
        )
      );
    };

    const onTyping = (event: ChatTypingEvent) => {
      if (!mounted || event.deliveryId !== deliveryId) return;
      if (event.userId === user?.id) return;

      if (remoteTypingTimerRef.current) {
        clearTimeout(remoteTypingTimerRef.current);
        remoteTypingTimerRef.current = null;
      }

      if (event.isTyping) {
        setRemoteTyping(true);
        remoteTypingTimerRef.current = setTimeout(() => {
          if (mounted) setRemoteTyping(false);
        }, REMOTE_TYPING_TIMEOUT_MS);
      } else {
        setRemoteTyping(false);
      }
    };

    const onClosed = (event: ChatClosedEvent) => {
      if (!mounted || event.deliveryId !== deliveryId) return;
      applyClosedState(event);
    };

    const handleAppStateChange = (nextState: AppStateStatus) => {
      if (!mounted) return;
      if (nextState === "active") {
        if (activeSocket?.connected) {
          joinChatRoom(activeSocket);
        }
        void loadInitialThread(true);
      } else if (typingActiveRef.current) {
        emitTyping(false);
      }
    };

    const appStateSub = AppState.addEventListener("change", handleAppStateChange);

    const setup = async () => {
      const socket = await getSocket();
      if (!mounted) return;
      activeSocket = socket;
      socketRef.current = socket;

      setIsReconnecting(!socket.connected);

      socket.on("connect", onConnect);
      socket.on("disconnect", onDisconnect);
      socket.on("chat:message", onMessage);
      socket.on("chat:read", onRead);
      socket.on("chat:typing", onTyping);
      socket.on("chat:closed", onClosed);

      joinChatRoom(socket);
    };

    void setup();

    return () => {
      mounted = false;
      appStateSub.remove();
      if (activeSocket) {
        if (typingActiveRef.current && activeSocket.connected) {
          activeSocket.emit("chat:typing", { deliveryId, isTyping: false });
          typingActiveRef.current = false;
        }
        activeSocket.emit("chat:room:leave", deliveryId);
        activeSocket.off("connect", onConnect);
        activeSocket.off("disconnect", onDisconnect);
        activeSocket.off("chat:message", onMessage);
        activeSocket.off("chat:read", onRead);
        activeSocket.off("chat:typing", onTyping);
        activeSocket.off("chat:closed", onClosed);
      }
      socketRef.current = null;
    };
  }, [
    deliveryId,
    user?.id,
    applyClosedState,
    emitTyping,
    loadInitialThread,
    scheduleMarkRead,
  ]);

  const handleLoadMore = useCallback(async () => {
    const cursor = cursorRef.current;
    if (!hasMore || !cursor || loadingMoreRef.current || isInitialLoading) return;

    loadingMoreRef.current = true;
    setIsLoadingMore(true);

    try {
      const res = await fetchDeliveryMessages(deliveryId, {
        limit: 30,
        before: cursor.before,
        beforeId: cursor.beforeId,
      });
      if (!isMountedRef.current) return;

      setMessages((prev) => mergeMessageList(prev, res.messages));
      cursorRef.current = res.nextCursor;
      setHasMore(res.hasMore);
    } catch {
      // Silent pagination failure; user can scroll again to retry
    } finally {
      loadingMoreRef.current = false;
      if (isMountedRef.current) setIsLoadingMore(false);
    }
  }, [deliveryId, hasMore, isInitialLoading]);

  const dispatchMessage = useCallback(
    async (params: {
      body: string;
      messageType: "TEXT" | "QUICK_REPLY";
      clientMessageId: string;
      isRetry?: boolean;
    }) => {
      const trimmed = params.body.trim();
      if (!trimmed || !canSend || !viewerRole || viewerRole === "ADMIN") return;

      const optimisticId = `local-${params.clientMessageId}`;
      const optimisticRow: DeliveryChatMessage = {
        id: optimisticId,
        deliveryId,
        senderId: user?.id ?? null,
        senderRole: viewerRole,
        messageType: params.messageType,
        body: trimmed,
        clientMessageId: params.clientMessageId,
        readAt: null,
        createdAt: new Date().toISOString(),
        localStatus: "sending",
      };

      setMessages((prev) =>
        params.isRetry
          ? prev.map((m) =>
              m.clientMessageId === params.clientMessageId
                ? { ...m, localStatus: "sending" }
                : m
            )
          : mergeMessageList(prev, [optimisticRow])
      );

      if (!params.isRetry) {
        listRef.current?.scrollToOffset({ offset: 0, animated: true });
      }

      try {
        const { message } = await sendDeliveryMessage({
          deliveryId,
          body: trimmed,
          messageType: params.messageType,
          clientMessageId: params.clientMessageId,
        });
        if (!isMountedRef.current) return;

        setMessages((prev) =>
          mergeMessageList(prev, [{ ...message, localStatus: undefined }])
        );
      } catch (err) {
        if (!isMountedRef.current) return;
        const { code, message } = extractErrorInfo(err);

        if (code === "CHAT_CLOSED") {
          setMessages((prev) =>
            prev.filter((m) => m.clientMessageId !== params.clientMessageId)
          );
          applyClosedState({
            deliveryId,
            status: deliveryStatusRef.current || "DELIVERED",
            closedAt: new Date().toISOString(),
            reason: message,
          });
          toast.warning("Chat closed", message);
          return;
        }

        setMessages((prev) =>
          prev.map((m) =>
            m.clientMessageId === params.clientMessageId
              ? { ...m, localStatus: "failed" }
              : m
          )
        );
        toast.error("Message not sent", message);
      }
    },
    [canSend, viewerRole, deliveryId, user?.id, applyClosedState]
  );

  const handleSendText = () => {
    const trimmed = draft.trim();
    if (!trimmed || !canSend) return;

    if (typingIdleTimerRef.current) {
      clearTimeout(typingIdleTimerRef.current);
      typingIdleTimerRef.current = null;
    }
    emitTyping(false);
    setSendPressed(false);
    setDraft("");

    void dispatchMessage({
      body: trimmed,
      messageType: "TEXT",
      clientMessageId: createClientMessageId(),
    });
  };

  const handleSendQuickReply = (text: string) => {
    if (!canSend) return;
    emitTyping(false);
    void dispatchMessage({
      body: text,
      messageType: "QUICK_REPLY",
      clientMessageId: createClientMessageId(),
    });
  };

  const handleRetryMessage = (msg: DeliveryChatMessage) => {
    if (!msg.clientMessageId || msg.messageType === "SYSTEM") return;
    if (!canSend) {
      toast.warning("Chat closed", "This delivery has ended.");
      return;
    }

    void dispatchMessage({
      body: msg.body,
      messageType: msg.messageType,
      clientMessageId: msg.clientMessageId,
      isRetry: true,
    });
  };

  const handleDraftChange = (text: string) => {
    setDraft(text);
    if (!canSend) return;

    if (typingIdleTimerRef.current) {
      clearTimeout(typingIdleTimerRef.current);
      typingIdleTimerRef.current = null;
    }

    if (text.trim().length > 0) {
      emitTyping(true);
      typingIdleTimerRef.current = setTimeout(() => {
        emitTyping(false);
      }, TYPING_IDLE_MS);
    } else if (typingActiveRef.current) {
      emitTyping(false);
    }
  };

  const handleCallPress = async () => {
    const phone = counterparty?.phoneNumber?.trim();
    if (!phone || !canSend) return;
    try {
      await Linking.openURL(`tel:${phone.replace(/[^\d+]/g, "")}`);
    } catch {
      toast.error("Unable to call", `Dial ${phone} manually.`);
    }
  };

  const quickReplies = useMemo(() => {
    if (viewerRole === "RIDER") return RIDER_QUICK_REPLIES;
    if (viewerRole === "SENDER") return SENDER_QUICK_REPLIES;
    return [];
  }, [viewerRole]);

  const headerTitle =
    counterparty?.firstName ||
    (viewerRole === "RIDER" ? "Sender" : "Your rider");
  const headerInitials = getInitials(counterparty?.fullName ?? headerTitle, "S");
  const showAvatar =
    Boolean(counterparty?.avatarUrl) &&
    failedAvatarUrl !== counterparty?.avatarUrl;

  const headerSubtitle = remoteTyping
    ? `${trackingCode ? `${trackingCode} · ` : ""}typing…`
    : chatState === "CLOSED"
      ? `${trackingCode ? `${trackingCode} · ` : ""}Chat closed`
      : chatState === "NOT_OPEN"
        ? "Waiting for rider assignment"
        : trackingCode || (viewerRole === "RIDER" ? "Sender" : "Assigned rider");

  const renderMessageItem = ({
    item,
    index,
  }: {
    item: DeliveryChatMessage;
    index: number;
  }) => {
    const olderMsg = messages[index + 1];
    const newerMsg = messages[index - 1];

    const currentDay = getDayKey(item.createdAt);
    const showDayDivider = !olderMsg || getDayKey(olderMsg.createdAt) !== currentDay;

    const isSystem = item.senderRole === "SYSTEM" || item.messageType === "SYSTEM";
    const isMine = !isSystem && item.senderId === user?.id;

    const sameAsOlder =
      Boolean(olderMsg) &&
      olderMsg.senderRole !== "SYSTEM" &&
      olderMsg.senderId === item.senderId &&
      currentDay === getDayKey(olderMsg.createdAt) &&
      Math.abs(Date.parse(item.createdAt) - Date.parse(olderMsg.createdAt)) <
        GROUP_WINDOW_MS;

    const sameAsNewer =
      Boolean(newerMsg) &&
      newerMsg.senderRole !== "SYSTEM" &&
      newerMsg.senderId === item.senderId &&
      currentDay === getDayKey(newerMsg.createdAt) &&
      Math.abs(Date.parse(newerMsg.createdAt) - Date.parse(item.createdAt)) <
        GROUP_WINDOW_MS;

    return (
      <View>
        {showDayDivider ? (
          <View style={styles.dayDividerWrap}>
            <Text style={styles.dayDividerText}>
              {formatDayLabel(item.createdAt)}
            </Text>
          </View>
        ) : null}

        {isSystem ? (
          <View style={styles.systemWrap}>
            <Text style={styles.systemText}>{item.body}</Text>
          </View>
        ) : isMine ? (
          <View
            style={[
              styles.rowRight,
              sameAsOlder ? styles.groupedGap : styles.normalGap,
            ]}
          >
            <Pressable
              disabled={item.localStatus !== "failed"}
              onPress={() => handleRetryMessage(item)}
              style={[
                styles.bubbleMine,
                sameAsNewer && styles.bubbleMineTightBottom,
                item.localStatus === "failed" && styles.bubbleFailed,
              ]}
            >
              <Text style={styles.bubbleMineText}>{item.body}</Text>
            </Pressable>

            {!sameAsNewer || item.localStatus ? (
              <View style={styles.metaRowRight}>
                {item.localStatus === "failed" ? (
                  <Pressable
                    onPress={() => handleRetryMessage(item)}
                    hitSlop={8}
                    style={styles.retryRow}
                  >
                    <AlertCircle size={12} color="#DC2626" strokeWidth={2.2} />
                    <Text style={styles.retryText}>Not sent · Tap to retry</Text>
                  </Pressable>
                ) : item.localStatus === "sending" ? (
                  <Text style={styles.metaTime}>Sending…</Text>
                ) : (
                  <>
                    <Text style={styles.metaTime}>
                      {formatMessageTime(item.createdAt)}
                    </Text>
                    {item.readAt ? (
                      <CheckCheck size={13} color="#059669" strokeWidth={2.4} />
                    ) : (
                      <Check size={13} color="#94A3B8" strokeWidth={2.2} />
                    )}
                  </>
                )}
              </View>
            ) : null}
          </View>
        ) : (
          <View
            style={[
              styles.rowLeft,
              sameAsOlder ? styles.groupedGap : styles.normalGap,
            ]}
          >
            <View
              style={[
                styles.bubbleTheirs,
                sameAsNewer && styles.bubbleTheirsTightBottom,
              ]}
            >
              <Text style={styles.bubbleTheirsText}>{item.body}</Text>
            </View>
            {!sameAsNewer ? (
              <View style={styles.metaRowLeft}>
                <Text style={styles.metaTime}>
                  {formatMessageTime(item.createdAt)}
                </Text>
              </View>
            ) : null}
          </View>
        )}
      </View>
    );
  };

  const canSendNow = draft.trim().length > 0 && canSend;
  const bottomPad = isKeyboardVisible ? 8 : Math.max(insets.bottom, 10);

  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <StatusBar barStyle="dark-content" />

      {/* Header */}
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Back to trip"
          style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}
        >
          <ArrowLeft size={20} color="#0B0F19" strokeWidth={2.2} />
        </Pressable>

        <View style={styles.headerIdentity}>
          {showAvatar && counterparty?.avatarUrl ? (
            <Image
              source={{ uri: counterparty.avatarUrl }}
              style={styles.avatarImage}
              onError={() => setFailedAvatarUrl(counterparty.avatarUrl)}
            />
          ) : (
            <View style={styles.avatarFallback}>
              <Text style={styles.avatarInitials}>{headerInitials}</Text>
            </View>
          )}
          <View style={styles.headerTextWrap}>
            <Text numberOfLines={1} style={styles.headerTitle}>
              {headerTitle}
            </Text>
            <Text
              numberOfLines={1}
              style={[
                styles.headerSubtitle,
                remoteTyping && styles.headerSubtitleTyping,
              ]}
            >
              {headerSubtitle}
            </Text>
          </View>
        </View>

        {canSend && counterparty?.phoneNumber ? (
          <Pressable
            onPress={() => void handleCallPress()}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Call counterparty"
            style={({ pressed }) => [styles.callBtn, pressed && styles.pressed]}
          >
            <Phone size={17} color="#059669" strokeWidth={2.2} />
          </Pressable>
        ) : (
          <View style={styles.headerSpacer} />
        )}
      </View>

      {/* Subtle connection indicator */}
      {isReconnecting && chatState === "OPEN" ? (
        <View style={styles.reconnectStrip}>
          <Text style={styles.reconnectText}>Reconnecting live chat…</Text>
        </View>
      ) : null}

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        {/* Body */}
        <View style={styles.flex}>
          {isInitialLoading ? (
            <View style={styles.centerState}>
              <ActivityIndicator size="small" color="#059669" />
              <Text style={styles.stateBody}>Loading conversation…</Text>
            </View>
          ) : loadError ? (
            <View style={styles.centerState}>
              <AlertCircle size={24} color="#64748B" strokeWidth={1.9} />
              <Text style={styles.stateTitle}>Unable to open chat</Text>
              <Text style={styles.stateBody}>{loadError}</Text>
              <Pressable
                onPress={() => void loadInitialThread(false)}
                style={({ pressed }) => [styles.retryBtn, pressed && styles.pressed]}
              >
                <RefreshCw size={14} color="#0B0F19" strokeWidth={2.2} />
                <Text style={styles.retryBtnText}>Try again</Text>
              </Pressable>
            </View>
          ) : chatState === "NOT_OPEN" ? (
            <View style={styles.centerState}>
              <MessageSquare size={24} color="#64748B" strokeWidth={1.8} />
              <Text style={styles.stateTitle}>Chat opens once assigned</Text>
              <Text style={styles.stateBody}>
                As soon as a rider is matched to this trip, you can coordinate pickup and gate directions right here.
              </Text>
            </View>
          ) : messages.length === 0 ? (
            <View style={styles.centerState}>
              <MessageSquare size={24} color="#94A3B8" strokeWidth={1.8} />
              <Text style={styles.stateTitle}>Start the conversation</Text>
              <Text style={styles.stateBody}>
                Share landmark notes, gate codes, or arrival updates. Chat closes automatically once the delivery finishes.
              </Text>
            </View>
          ) : (
            <FlatList
              ref={listRef}
              data={messages}
              inverted
              keyExtractor={(item) => item.id}
              renderItem={renderMessageItem}
              keyboardDismissMode="interactive"
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.listContent}
              showsVerticalScrollIndicator={false}
              onEndReached={() => void handleLoadMore()}
              onEndReachedThreshold={0.25}
              ListFooterComponent={
                isLoadingMore ? (
                  <View style={styles.loadMoreWrap}>
                    <ActivityIndicator size="small" color="#64748B" />
                  </View>
                ) : undefined
              }
            />
          )}
        </View>

        {/* Bottom Dock: Composer OR Read-only Closed Bar */}
        {chatState === "CLOSED" ||
        (!canSend &&
          chatState !== "NOT_OPEN" &&
          !isInitialLoading &&
          !loadError) ? (
          <View style={[styles.closedBar, { paddingBottom: bottomPad }]}>
            <View style={styles.closedPill}>
              <Lock size={14} color="#64748B" strokeWidth={2.2} />
              <Text style={styles.closedText}>
                {closedReason ?? getClosedBannerText(deliveryStatus)}
              </Text>
            </View>
          </View>
        ) : chatState === "OPEN" &&
          canSend &&
          !isInitialLoading &&
          !loadError ? (
          <View style={[styles.composerDock, { paddingBottom: bottomPad }]}>
            {/* One-tap quick replies */}
            {quickReplies.length > 0 ? (
              <FlatList
                data={quickReplies}
                horizontal
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                keyExtractor={(item) => item}
                contentContainerStyle={styles.chipsContent}
                renderItem={({ item }) => (
                  <Pressable
                    onPress={() => handleSendQuickReply(item)}
                    style={({ pressed }) => [styles.chip, pressed && styles.chipPressed]}
                  >
                    <Text style={styles.chipText}>{item}</Text>
                  </Pressable>
                )}
              />
            ) : null}

            {/* Input row */}
            <View style={styles.inputRow}>
              <View style={styles.inputWrap}>
                <TextInput
                  value={draft}
                  onChangeText={handleDraftChange}
                  onBlur={() => emitTyping(false)}
                  placeholder="Message..."
                  placeholderTextColor="#94A3B8"
                  multiline
                  maxLength={1000}
                  style={styles.textInput}
                />
              </View>
              <Pressable
                collapsable={false}
                onPress={handleSendText}
                onPressIn={() => setSendPressed(true)}
                onPressOut={() => setSendPressed(false)}
                disabled={!canSendNow}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel="Send message"
                style={[
                  styles.sendBtn,
                  canSendNow ? styles.sendBtnActive : styles.sendBtnDisabled,
                  sendPressed && canSendNow && styles.pressed,
                ]}
              >
                {canSendNow ? (
                  <Send
                    key="send-active"
                    size={17}
                    color="#FFFFFF"
                    stroke="#FFFFFF"
                    strokeWidth={2.2}
                  />
                ) : (
                  <Send
                    key="send-disabled"
                    size={17}
                    color="#64748B"
                    stroke="#64748B"
                    strokeWidth={2.2}
                  />
                )}
              </Pressable>
            </View>
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: "#FFFFFF",
  },
  flex: {
    flex: 1,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#E2E8F0",
    backgroundColor: "#FFFFFF",
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  headerIdentity: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minWidth: 0,
  },
  avatarImage: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "#E2E8F0",
  },
  avatarFallback: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "#0B0F19",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInitials: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "700",
    letterSpacing: -0.2,
  },
  headerTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  headerTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: "#0B0F19",
    letterSpacing: -0.2,
  },
  headerSubtitle: {
    fontSize: 12,
    fontWeight: "500",
    color: "#64748B",
    marginTop: 1,
    fontVariant: ["tabular-nums"],
  },
  headerSubtitleTyping: {
    color: "#059669",
    fontWeight: "600",
  },
  callBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#ECFDF5",
    borderWidth: 1,
    borderColor: "#A7F3D0",
  },
  headerSpacer: {
    width: 38,
    height: 38,
  },
  reconnectStrip: {
    paddingVertical: 6,
    paddingHorizontal: 16,
    backgroundColor: "#FFFBEB",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#FDE68A",
    alignItems: "center",
  },
  reconnectText: {
    fontSize: 11.5,
    fontWeight: "600",
    color: "#B45309",
  },
  centerState: {
    flex: 1,
    paddingHorizontal: 32,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  stateTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: "#0B0F19",
    marginTop: 4,
    textAlign: "center",
  },
  stateBody: {
    fontSize: 13,
    lineHeight: 19,
    color: "#64748B",
    textAlign: "center",
  },
  retryBtn: {
    marginTop: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  retryBtnText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#0B0F19",
  },
  listContent: {
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  loadMoreWrap: {
    paddingVertical: 12,
    alignItems: "center",
  },
  dayDividerWrap: {
    alignItems: "center",
    marginVertical: 14,
  },
  dayDividerText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#64748B",
    backgroundColor: "#F8FAFC",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#E2E8F0",
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
    overflow: "hidden",
  },
  systemWrap: {
    alignItems: "center",
    marginVertical: 10,
    paddingHorizontal: 20,
  },
  systemText: {
    fontSize: 11.5,
    lineHeight: 16,
    fontWeight: "600",
    color: "#475569",
    backgroundColor: "#F1F5F9",
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    textAlign: "center",
    overflow: "hidden",
  },
  normalGap: {
    marginTop: 10,
  },
  groupedGap: {
    marginTop: 3,
  },
  rowRight: {
    alignItems: "flex-end",
  },
  rowLeft: {
    alignItems: "flex-start",
  },
  bubbleMine: {
    maxWidth: "80%",
    backgroundColor: "#0B0F19",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 18,
    borderBottomRightRadius: 6,
  },
  bubbleMineTightBottom: {
    borderBottomRightRadius: 12,
  },
  bubbleFailed: {
    backgroundColor: "#7F1D1D",
  },
  bubbleMineText: {
    fontSize: 14.5,
    lineHeight: 20,
    color: "#FFFFFF",
  },
  bubbleTheirs: {
    maxWidth: "80%",
    backgroundColor: "#F1F5F9",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 18,
    borderBottomLeftRadius: 6,
  },
  bubbleTheirsTightBottom: {
    borderBottomLeftRadius: 12,
  },
  bubbleTheirsText: {
    fontSize: 14.5,
    lineHeight: 20,
    color: "#0B0F19",
  },
  metaRowRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 3,
    paddingRight: 2,
  },
  metaRowLeft: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 3,
    paddingLeft: 2,
  },
  metaTime: {
    fontSize: 10.5,
    fontWeight: "500",
    color: "#94A3B8",
    fontVariant: ["tabular-nums"],
  },
  retryRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  retryText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#DC2626",
  },
  composerDock: {
    flexShrink: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#E2E8F0",
    backgroundColor: "#FFFFFF",
    paddingTop: 8,
  },
  chipsContent: {
    paddingHorizontal: 14,
    paddingBottom: 8,
    gap: 7,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  chipPressed: {
    backgroundColor: "#ECFDF5",
    borderColor: "#A7F3D0",
  },
  chipText: {
    fontSize: 12.5,
    fontWeight: "600",
    color: "#0B0F19",
  },
  inputRow: {
    width: "100%",
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    paddingHorizontal: 14,
  },
  inputWrap: {
    flex: 1,
    flexShrink: 1,
    minWidth: 0,
    minHeight: 42,
    maxHeight: 112,
    borderRadius: 21,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    paddingHorizontal: 15,
    paddingVertical: Platform.OS === "ios" ? 10 : 6,
    justifyContent: "center",
  },
  textInput: {
    fontSize: 14.5,
    lineHeight: 20,
    color: "#0B0F19",
    padding: 0,
    margin: 0,
  },
  sendBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
    flexShrink: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  sendBtnActive: {
    backgroundColor: "#059669",
    borderColor: "#059669",
  },
  sendBtnDisabled: {
    backgroundColor: "#F1F5F9",
    borderColor: "#E2E8F0",
  },
  closedBar: {
    flexShrink: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#E2E8F0",
    backgroundColor: "#F8FAFC",
    paddingTop: 10,
    paddingHorizontal: 16,
  },
  closedPill: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: "#F1F5F9",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#E2E8F0",
  },
  closedText: {
    fontSize: 12.5,
    fontWeight: "600",
    color: "#475569",
  },
  pressed: {
    opacity: 0.72,
  },
});