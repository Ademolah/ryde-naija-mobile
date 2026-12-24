import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import {
  AlertTriangle,
  Clock,
  CreditCard,
  Lock,
  ShieldCheck,
} from "lucide-react-native";
import {
  PaystackCheckoutModal,
  type PaymentConfirmedPayload,
} from "@/components/PaystackCheckoutModal";

interface SenderPaymentPinCardProps {
  deliveryId: string;
  trackingCode?: string;
  amountDueNgn: number;
  isPaid: boolean;
  isPod: boolean;
  paymentStatus:
    | "UNPAID"
    | "PENDING"
    | "PAID"
    | "REFUND_PENDING"
    | "REFUNDED"
    | "DISPUTED";
  dropoffPin: string | null;
  onPaymentConfirmed: (payload: PaymentConfirmedPayload) => void;
  onPaymentStateChanged?: (status: string) => void;
}

function formatNgn(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `₦${safe.toLocaleString("en-NG", {
    minimumFractionDigits: safe % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function SenderPaymentPinCard({
  deliveryId,
  trackingCode,
  amountDueNgn,
  isPaid,
  isPod,
  paymentStatus,
  dropoffPin,
  onPaymentConfirmed,
  onPaymentStateChanged,
}: SenderPaymentPinCardProps) {
  const [checkoutOpen, setCheckoutOpen] = useState(false);

  const onConfirmedRef = useRef(onPaymentConfirmed);
  const onStateChangedRef = useRef(onPaymentStateChanged);

  useEffect(() => {
    onConfirmedRef.current = onPaymentConfirmed;
    onStateChangedRef.current = onPaymentStateChanged;
  }, [onPaymentConfirmed, onPaymentStateChanged]);

  const handleClose = useCallback(() => {
    setCheckoutOpen(false);
  }, []);

  const handlePaymentConfirmed = useCallback(
    (payload: PaymentConfirmedPayload) => {
      // To skip the in-modal receipt and jump straight to the PIN card, uncomment:
      // setCheckoutOpen(false);
      onConfirmedRef.current(payload);
    },
    []
  );

  const handlePaymentStateChanged = useCallback((status: string) => {
    onStateChangedRef.current?.(status);
  }, []);

  const isDisputed = paymentStatus === "DISPUTED";
  const isRefundState =
    paymentStatus === "REFUND_PENDING" || paymentStatus === "REFUNDED";

  return (
    <>
      {isPaid ? (
        <View style={styles.paidCard}>
          <View style={styles.paidHeader}>
            <ShieldCheck size={18} color="#059669" strokeWidth={2.3} />
            <Text style={styles.paidTitle}>Payment confirmed</Text>
          </View>

          {dropoffPin ? (
            <View style={styles.pinBox}>
              <Text style={styles.pinLabel}>
                Private drop-off PIN (share with recipient only)
              </Text>
              <Text style={styles.pinValue}>
                {dropoffPin.split("").join("  ")}
              </Text>
            </View>
          ) : (
            <View style={styles.waitPinRow}>
              <Clock size={14} color="#047857" strokeWidth={2.2} />
              <Text style={styles.waitPinText}>
                Syncing your private drop-off PIN...
              </Text>
            </View>
          )}
        </View>
      ) : (
        <View style={styles.pendingCard}>
          <View style={styles.pendingTop}>
            <View style={styles.lockBadge}>
              {isDisputed || isRefundState ? (
                <AlertTriangle size={13} color="#B45309" strokeWidth={2.3} />
              ) : (
                <Lock size={13} color="#B45309" strokeWidth={2.3} />
              )}
              <Text style={styles.lockBadgeText}>
                {isDisputed
                  ? "Payment disputed"
                  : paymentStatus === "REFUND_PENDING"
                    ? "Refund queued"
                    : paymentStatus === "REFUNDED"
                      ? "Payment refunded"
                      : "Drop-off PIN locked"}
              </Text>
            </View>
            <Text style={styles.amountText}>{formatNgn(amountDueNgn)}</Text>
          </View>

          <Text style={styles.pendingDesc}>
            {isPod
              ? "Your private 4-digit drop-off PIN unlocks automatically once Paystack confirms this Pay on Delivery payment."
              : "Complete payment to unlock your private 4-digit drop-off PIN for handover."}
          </Text>

          {!isDisputed ? (
            <Pressable
              onPress={() => setCheckoutOpen(true)}
              style={styles.payBtn}
            >
              <CreditCard size={16} color="#FFFFFF" strokeWidth={2.3} />
              <Text style={styles.payBtnText}>
                {paymentStatus === "PENDING"
                  ? "Resume / verify payment"
                  : "Make payment here"}
              </Text>
            </Pressable>
          ) : null}
        </View>
      )}

      <PaystackCheckoutModal
        visible={checkoutOpen}
        deliveryId={deliveryId}
        trackingCode={trackingCode}
        onClose={handleClose}
        onPaymentConfirmed={handlePaymentConfirmed}
        onPaymentStateChanged={handlePaymentStateChanged}
      />
    </>
  );
}

const styles = StyleSheet.create({
  paidCard: {
    padding: 16,
    borderRadius: 18,
    backgroundColor: "#ECFDF5",
    borderWidth: 1,
    borderColor: "#A7F3D0",
    gap: 12,
  },
  paidHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  paidTitle: { fontSize: 14, fontWeight: "700", color: "#065F46" },
  pinBox: {
    backgroundColor: "#FFFFFF",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#A7F3D0",
    paddingVertical: 12,
    paddingHorizontal: 14,
    alignItems: "center",
  },
  pinLabel: {
    fontSize: 11,
    color: "#047857",
    fontWeight: "600",
    textAlign: "center",
  },
  pinValue: {
    fontSize: 28,
    fontWeight: "800",
    color: "#0B0F19",
    marginTop: 4,
    letterSpacing: 2,
  },
  waitPinRow: { flexDirection: "row", alignItems: "center", gap: 7 },
  waitPinText: { fontSize: 12, color: "#047857" },
  pendingCard: {
    padding: 16,
    borderRadius: 18,
    backgroundColor: "#FFFBEB",
    borderWidth: 1,
    borderColor: "#FDE68A",
    gap: 10,
  },
  pendingTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  lockBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: "#FEF3C7",
  },
  lockBadgeText: { fontSize: 11, fontWeight: "700", color: "#92400E" },
  amountText: { fontSize: 17, fontWeight: "800", color: "#0B0F19" },
  pendingDesc: { fontSize: 12, lineHeight: 17, color: "#78350F" },
  payBtn: {
    marginTop: 4,
    height: 46,
    borderRadius: 12,
    backgroundColor: "#0B0F19",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  payBtnText: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" },
});