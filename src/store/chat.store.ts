import { create } from "zustand";
import type { ChatClosedEvent } from "@/types/chat";

interface ChatStoreState {
  activeChatDeliveryId: string | null;
  unreadByDelivery: Record<string, number>;
  closedByDelivery: Record<string, ChatClosedEvent>;
  setActiveChatDeliveryId: (deliveryId: string | null) => void;
  setUnreadCount: (deliveryId: string, count: number) => void;
  incrementUnread: (deliveryId: string) => void;
  clearUnread: (deliveryId: string) => void;
  markDeliveryClosed: (event: ChatClosedEvent) => void;
  reset: () => void;
}

export const useChatStore = create<ChatStoreState>((set) => ({
  activeChatDeliveryId: null,
  unreadByDelivery: {},
  closedByDelivery: {},

  setActiveChatDeliveryId: (deliveryId) =>
    set({ activeChatDeliveryId: deliveryId }),

  setUnreadCount: (deliveryId, count) =>
    set((state) => ({
      unreadByDelivery: {
        ...state.unreadByDelivery,
        [deliveryId]: Math.max(0, Math.floor(count)),
      },
    })),

  incrementUnread: (deliveryId) =>
    set((state) => ({
      unreadByDelivery: {
        ...state.unreadByDelivery,
        [deliveryId]: (state.unreadByDelivery[deliveryId] ?? 0) + 1,
      },
    })),

  clearUnread: (deliveryId) =>
    set((state) => {
      if (!state.unreadByDelivery[deliveryId]) return state;
      return {
        unreadByDelivery: {
          ...state.unreadByDelivery,
          [deliveryId]: 0,
        },
      };
    }),

  markDeliveryClosed: (event) =>
    set((state) => {
      const existing = state.closedByDelivery[event.deliveryId];
      if (
        existing &&
        existing.status === event.status &&
        existing.reason === event.reason
      ) {
        return state;
      }
      return {
        closedByDelivery: {
          ...state.closedByDelivery,
          [event.deliveryId]: event,
        },
      };
    }),

  reset: () =>
    set({
      activeChatDeliveryId: null,
      unreadByDelivery: {},
      closedByDelivery: {},
    }),
}));