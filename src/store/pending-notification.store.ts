import { create } from "zustand";

interface PendingNotificationState {
  pendingRequestDeliveryId: string | null;
  pendingRequestNonce: number;
  setPendingRequestDeliveryId: (deliveryId: string | null) => void;
  clearPendingRequestDeliveryId: (deliveryId?: string) => void;
}

export const usePendingNotificationStore = create<PendingNotificationState>(
  (set) => ({
    pendingRequestDeliveryId: null,
    pendingRequestNonce: 0,
    setPendingRequestDeliveryId: (deliveryId) =>
      set((state) => ({
        pendingRequestDeliveryId: deliveryId,
        pendingRequestNonce: deliveryId
          ? state.pendingRequestNonce + 1
          : state.pendingRequestNonce,
      })),
    clearPendingRequestDeliveryId: (deliveryId) =>
      set((state) => {
        if (deliveryId && state.pendingRequestDeliveryId !== deliveryId) {
          return state;
        }
        return { pendingRequestDeliveryId: null };
      }),
  })
);
