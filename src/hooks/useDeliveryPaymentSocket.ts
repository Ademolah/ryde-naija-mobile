import { useEffect, useRef } from "react";
import { getSocket } from "@/lib/socket";

export interface PaymentConfirmedEvent {
  deliveryId: string;
  paymentStatus: string;
  amountNgn: number;
  channel: string | null;
  overpaidRefundQueued: boolean;
}

export interface PaymentUpdatedEvent {
  deliveryId: string;
  status: string;
  refundQueued?: boolean;
}

export interface EscrowSettledEvent {
  deliveryId: string;
  totalPaid: number;
}

export interface DropoffPinReadyEvent {
  deliveryId: string;
  dropoffPin: string | null;
}

export interface RefundUpdatedEvent {
  deliveryId: string;
  status: string;
}

interface UseDeliveryPaymentSocketOptions {
  deliveryId?: string;
  enabled?: boolean;
  /** Optional room join event if your tracking screen hasn't already joined the delivery room. */
  joinEvent?: string;
  onPaymentConfirmed?: (payload: PaymentConfirmedEvent) => void;
  onPaymentUpdated?: (payload: PaymentUpdatedEvent) => void;
  onEscrowSettled?: (payload: EscrowSettledEvent) => void;
  onDropoffPinReady?: (payload: DropoffPinReadyEvent) => void;
  onRefundUpdated?: (payload: RefundUpdatedEvent) => void;
}

export function useDeliveryPaymentSocket({
  deliveryId,
  enabled = true,
  joinEvent,
  onPaymentConfirmed,
  onPaymentUpdated,
  onEscrowSettled,
  onDropoffPinReady,
  onRefundUpdated,
}: UseDeliveryPaymentSocketOptions): void {
  const callbacksRef = useRef({
    onPaymentConfirmed,
    onPaymentUpdated,
    onEscrowSettled,
    onDropoffPinReady,
    onRefundUpdated,
  });

  useEffect(() => {
    callbacksRef.current = {
      onPaymentConfirmed,
      onPaymentUpdated,
      onEscrowSettled,
      onDropoffPinReady,
      onRefundUpdated,
    };
  }, [
    onPaymentConfirmed,
    onPaymentUpdated,
    onEscrowSettled,
    onDropoffPinReady,
    onRefundUpdated,
  ]);

  useEffect(() => {
    if (!enabled || !deliveryId) return;

    let active = true;
    let socketRef: Awaited<ReturnType<typeof getSocket>> | null = null;

    const handleConfirmed = (payload: PaymentConfirmedEvent) => {
      if (!active || payload.deliveryId !== deliveryId) return;
      callbacksRef.current.onPaymentConfirmed?.(payload);
    };

    const handleUpdated = (payload: PaymentUpdatedEvent) => {
      if (!active || payload.deliveryId !== deliveryId) return;
      callbacksRef.current.onPaymentUpdated?.(payload);
    };

    const handleSettled = (payload: EscrowSettledEvent) => {
      if (!active || payload.deliveryId !== deliveryId) return;
      callbacksRef.current.onEscrowSettled?.(payload);
    };

    const handlePinReady = (payload: DropoffPinReadyEvent) => {
      if (!active || payload.deliveryId !== deliveryId) return;
      callbacksRef.current.onDropoffPinReady?.(payload);
    };

    const handleRefundUpdated = (payload: RefundUpdatedEvent) => {
      if (!active || payload.deliveryId !== deliveryId) return;
      callbacksRef.current.onRefundUpdated?.(payload);
    };

    const attach = async () => {
      const socket = await getSocket();
      if (!active) return;
      socketRef = socket;

      if (joinEvent) {
        socket.emit(joinEvent, deliveryId);
      }

      socket.on("delivery:payment_confirmed", handleConfirmed);
      socket.on("delivery:payment_updated", handleUpdated);
      socket.on("pod:escrow:settled", handleSettled);
      socket.on("pod:dropoff_pin:ready", handlePinReady);
      socket.on("delivery:refund_updated", handleRefundUpdated);
    };

    void attach();

    return () => {
      active = false;
      if (socketRef) {
        socketRef.off("delivery:payment_confirmed", handleConfirmed);
        socketRef.off("delivery:payment_updated", handleUpdated);
        socketRef.off("pod:escrow:settled", handleSettled);
        socketRef.off("pod:dropoff_pin:ready", handlePinReady);
        socketRef.off("delivery:refund_updated", handleRefundUpdated);
      }
    };
  }, [deliveryId, enabled, joinEvent]);
}