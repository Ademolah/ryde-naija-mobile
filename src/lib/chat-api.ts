import { api } from "@/lib/api";
import type {
  ChatSummaryResponse,
  DeliveryChatMessage,
  ListMessagesResponse,
  MarkReadResponse,
  SendMessageResponse,
} from "@/types/chat";

/**
 * Generates an RFC 9562 / v4 UUID for idempotent retry safety without
 * requiring an extra native crypto dependency or rebuild.
 */
export function createClientMessageId(): string {
  const maybeRandomUUID = globalThis.crypto?.randomUUID;
  if (typeof maybeRandomUUID === "function") {
    return maybeRandomUUID.call(globalThis.crypto);
  }

  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (ch) => {
    const r = (Math.random() * 16) | 0;
    const v = ch === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export async function fetchChatSummary(
  deliveryId: string
): Promise<ChatSummaryResponse> {
  const res = await api.get<{ status: string; data: ChatSummaryResponse }>(
    `/deliveries/${deliveryId}/chat/summary`
  );
  return res.data.data;
}

export async function fetchDeliveryMessages(
  deliveryId: string,
  params?: { limit?: number; before?: string; beforeId?: string }
): Promise<ListMessagesResponse> {
  const res = await api.get<{ status: string; data: ListMessagesResponse }>(
    `/deliveries/${deliveryId}/messages`,
    { params }
  );
  return res.data.data;
}

export async function sendDeliveryMessage(params: {
  deliveryId: string;
  body: string;
  messageType?: "TEXT" | "QUICK_REPLY";
  clientMessageId: string;
}): Promise<SendMessageResponse> {
  const res = await api.post<{
    status: string;
    data: DeliveryChatMessage;
    duplicate?: boolean;
  }>(`/deliveries/${params.deliveryId}/messages`, {
    body: params.body,
    messageType: params.messageType ?? "TEXT",
    clientMessageId: params.clientMessageId,
  });

  return {
    message: res.data.data,
    duplicate: Boolean(res.data.duplicate),
  };
}

export async function markDeliveryMessagesRead(
  deliveryId: string
): Promise<MarkReadResponse> {
  const res = await api.post<{ status: string; data: MarkReadResponse }>(
    `/deliveries/${deliveryId}/messages/read`
  );
  return res.data.data;
}