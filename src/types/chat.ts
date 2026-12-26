export type ChatSenderRole = "SENDER" | "RIDER" | "SYSTEM";
export type ChatMessageType = "TEXT" | "QUICK_REPLY" | "SYSTEM";
export type ChatState = "NOT_OPEN" | "OPEN" | "CLOSED";
export type ChatViewerRole = "SENDER" | "RIDER" | "ADMIN";
export type LocalMessageStatus = "sending" | "sent" | "failed";

export interface DeliveryChatMessage {
  id: string;
  deliveryId: string;
  senderId: string | null;
  senderRole: ChatSenderRole;
  messageType: ChatMessageType;
  body: string;
  clientMessageId: string | null;
  readAt: string | null;
  createdAt: string;
  /** Local-only optimistic UI state (undefined for server rows) */
  localStatus?: LocalMessageStatus;
}

export interface ChatCounterparty {
  userId: string;
  role: "SENDER" | "RIDER";
  firstName: string;
  fullName: string;
  avatarUrl: string | null;
  phoneNumber: string | null;
}

export interface ChatSummaryResponse {
  deliveryId: string;
  trackingCode: string;
  status: string;
  viewerRole: ChatViewerRole;
  unreadCount: number;
  chatState: ChatState;
  canSend: boolean;
  closedAt: string | null;
}

export interface ListMessagesResponse extends ChatSummaryResponse {
  counterparty: ChatCounterparty | null;
  messages: DeliveryChatMessage[];
  hasMore: boolean;
  nextCursor: { before: string; beforeId: string } | null;
}

export interface SendMessageResponse {
  message: DeliveryChatMessage;
  duplicate: boolean;
}

export interface MarkReadResponse {
  deliveryId: string;
  updatedCount: number;
  readAt: string | null;
}

export interface ChatClosedEvent {
  deliveryId: string;
  status: string;
  closedAt: string;
  reason: string;
}

export interface ChatReadEvent {
  deliveryId: string;
  readByUserId: string;
  readAt: string;
}

export interface ChatTypingEvent {
  deliveryId: string;
  userId: string;
  senderRole: "SENDER" | "RIDER";
  isTyping: boolean;
}

export interface ChatRoomJoinAck {
  ok: boolean;
  chatState?: ChatState;
  canSend?: boolean;
  closedAt?: string | null;
  error?: string;
}