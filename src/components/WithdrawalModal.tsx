import { useEffect, useMemo, useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AlertTriangle, Landmark, ShieldCheck, X } from "lucide-react-native";
import { api } from "@/lib/api";
import { confirmAction, toast } from "@/lib/feedback";
import { Button } from "@/components/ui/Button";
import { SavedBankAccount } from "./BankAccountModal";

interface WithdrawModalProps {
  visible: boolean;
  availableBalance: number;
  bankAccount: SavedBankAccount | null;
  onClose: () => void;
  onSuccess: () => void;
}

const MIN_WITHDRAWAL_NGN = 500;
const MAX_WITHDRAWAL_NGN = 5_000_000;
const PRESET_AMOUNTS = [1000, 2500, 5000];

function formatNgn(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `₦${safe.toLocaleString("en-NG", {
    minimumFractionDigits: safe % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

function estimateTransferFeeNgn(amountNgn: number): number {
  const amountKobo = Math.round(amountNgn * 100);
  const baseFee =
    amountKobo <= 500_000 ? 10 : amountKobo <= 5_000_000 ? 25 : 50;
  const stampDuty = amountKobo >= 1_000_000 ? 50 : 0;
  return baseFee + stampDuty;
}

function createIdempotencyKey(): string {
  const ts = Date.now().toString(36);
  const randA = Math.random().toString(36).slice(2, 10);
  const randB = Math.random().toString(36).slice(2, 10);
  return `wd-${ts}-${randA}-${randB}`;
}

function sanitizeAmountInput(raw: string): string {
  const cleaned = raw.replace(/[^\d.]/g, "");
  const parts = cleaned.split(".");
  if (parts.length <= 1) return cleaned;
  return `${parts[0]}.${parts[1].slice(0, 2)}`;
}

function extractApiError(err: unknown): { status?: number; message: string } {
  const axiosErr = err as {
    response?: {
      status?: number;
      data?: { message?: string; error?: { message?: string } };
    };
    message?: string;
  };
  return {
    status: axiosErr?.response?.status,
    message:
      axiosErr?.response?.data?.message ??
      axiosErr?.response?.data?.error?.message ??
      axiosErr?.message ??
      "Could not process withdrawal. Please try again.",
  };
}

export function WithdrawModal({
  visible,
  availableBalance,
  bankAccount,
  onClose,
  onSuccess,
}: WithdrawModalProps) {
  const [amountInput, setAmountInput] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Keeps the same Idempotency-Key across network retries of an unchanged attempt
  const idempotencyKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!visible) {
      setAmountInput("");
      setSubmitting(false);
      idempotencyKeyRef.current = null;
    }
  }, [visible]);

  const parsedAmount = useMemo(() => {
    const val = Number(amountInput);
    return Number.isFinite(val) ? val : 0;
  }, [amountInput]);

  const feeEstimate = useMemo(
    () => (parsedAmount >= MIN_WITHDRAWAL_NGN ? estimateTransferFeeNgn(parsedAmount) : 0),
    [parsedAmount]
  );

  const validationError = useMemo(() => {
    if (!amountInput) return null;
    if (parsedAmount < MIN_WITHDRAWAL_NGN) {
      return `Minimum withdrawal is ${formatNgn(MIN_WITHDRAWAL_NGN)}.`;
    }
    if (parsedAmount > MAX_WITHDRAWAL_NGN) {
      return `Maximum single withdrawal is ${formatNgn(MAX_WITHDRAWAL_NGN)}.`;
    }
    if (parsedAmount > availableBalance) {
      return "Amount exceeds your available balance.";
    }
    return null;
  }, [amountInput, parsedAmount, availableBalance]);

  const canSubmit =
    Boolean(bankAccount) &&
    bankAccount?.nameMatch !== "MISMATCH_REVIEW" &&
    parsedAmount >= MIN_WITHDRAWAL_NGN &&
    parsedAmount <= Math.min(availableBalance, MAX_WITHDRAWAL_NGN) &&
    !submitting;

  const handleAmountChange = (text: string) => {
    const next = sanitizeAmountInput(text);
    if (next !== amountInput) {
      idempotencyKeyRef.current = null;
    }
    setAmountInput(next);
  };

  const handlePreset = (value: number) => {
    idempotencyKeyRef.current = null;
    setAmountInput(value % 1 === 0 ? String(value) : value.toFixed(2));
  };

  const handleSubmit = async () => {
    if (!canSubmit || !bankAccount) return;

    const amountRounded = Number(parsedAmount.toFixed(2));
    const confirmation = await confirmAction({
      title: "Confirm withdrawal",
      message: `Send ${formatNgn(amountRounded)} to ${bankAccount.bankName ?? "your bank"} (•••• ${bankAccount.accountLast4}) — ${bankAccount.accountName ?? "Verified account"}?`,
      confirmLabel: "Send withdrawal",
      cancelLabel: "Cancel",
      tone: "default",
    });
    if (!confirmation.confirmed) return;

    const key = idempotencyKeyRef.current ?? createIdempotencyKey();
    idempotencyKeyRef.current = key;

    setSubmitting(true);
    try {
      const res = await api.post(
        "/wallet/withdraw",
        { amountNgn: amountRounded },
        { headers: { "Idempotency-Key": key } }
      );

      const data = (res.data?.data ?? {}) as {
        pendingReconciliation?: boolean;
        payoutRequest?: { status?: string };
      };
      const status = String(data.payoutRequest?.status ?? "").toUpperCase();

      idempotencyKeyRef.current = null;

      if (data.pendingReconciliation) {
        toast.info(
          "Withdrawal processing",
          "Waiting for Paystack confirmation. Do not retry — check Payouts shortly."
        );
      } else if (status === "PENDING_OTP" || status === "PENDING_APPROVAL") {
        toast.info(
          "Withdrawal queued",
          `${formatNgn(amountRounded)} is awaiting payout approval.`
        );
      } else if (status === "SUCCESS") {
        toast.success(
          "Withdrawal sent",
          `${formatNgn(amountRounded)} is on its way to •••• ${bankAccount.accountLast4}.`
        );
      } else {
        toast.success(
          "Withdrawal submitted",
          `${formatNgn(amountRounded)} is being sent to your bank account.`
        );
      }

      onSuccess();
      onClose();
    } catch (err) {
      const parsed = extractApiError(err);
      // Clear key on definitive 4xx rejection so the user can fix and retry fresh
      if (parsed.status && parsed.status >= 400 && parsed.status < 500) {
        idempotencyKeyRef.current = null;
      }
      toast.error("Withdrawal failed", parsed.message);
    } finally {
      setSubmitting(false);
    }
  };

  const maxWithdrawable = Math.min(availableBalance, MAX_WITHDRAWAL_NGN);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.root} edges={["top", "bottom"]}>
        <StatusBar barStyle="dark-content" />

        <View style={styles.header}>
          <Pressable
            onPress={onClose}
            style={styles.closeBtn}
            accessibilityLabel="Close withdrawal window"
          >
            <X size={20} color="#0B0F19" strokeWidth={2.2} />
          </Pressable>
          <Text style={styles.headerTitle}>Withdraw funds</Text>
          <View style={{ width: 40 }} />
        </View>

        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={styles.flex}
        >
          <ScrollView
            contentContainerStyle={styles.body}
            keyboardShouldPersistTaps="handled"
          >
            {/* Destination Bank Card */}
            {bankAccount ? (
              <View style={styles.destCard}>
                <View style={styles.destIcon}>
                  <Landmark size={18} color="#059669" strokeWidth={2.1} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.destEyebrow}>Destination bank</Text>
                  <Text style={styles.destTitle} numberOfLines={1}>
                    {bankAccount.bankName ?? "Bank"} · ••••{" "}
                    {bankAccount.accountLast4}
                  </Text>
                  {bankAccount.accountName ? (
                    <Text style={styles.destSub} numberOfLines={1}>
                      {bankAccount.accountName}
                    </Text>
                  ) : null}
                </View>
                <ShieldCheck size={18} color="#059669" strokeWidth={2.2} />
              </View>
            ) : null}

            {/* Balance Reminder */}
            <View style={styles.balanceRow}>
              <Text style={styles.balanceLabel}>Available balance</Text>
              <Text style={styles.balanceValue}>
                {formatNgn(availableBalance)}
              </Text>
            </View>

            {/* Amount Field */}
            <Text style={styles.fieldLabel}>Amount to withdraw (₦)</Text>
            <View
              style={[
                styles.amountBox,
                validationError ? styles.amountBoxError : null,
              ]}
            >
              <Text style={styles.nairaPrefix}>₦</Text>
              <TextInput
                value={amountInput}
                onChangeText={handleAmountChange}
                placeholder="0"
                placeholderTextColor="#94A3B8"
                keyboardType="decimal-pad"
                style={styles.amountInput}
              />
            </View>

            {validationError ? (
              <View style={styles.validationRow}>
                <AlertTriangle size={13} color="#DC2626" strokeWidth={2.2} />
                <Text style={styles.validationText}>{validationError}</Text>
              </View>
            ) : null}

            {/* Quick Presets */}
            <View style={styles.presetsRow}>
              {PRESET_AMOUNTS.map((amt) => {
                const disabled = amt > maxWithdrawable;
                return (
                  <Pressable
                    key={amt}
                    disabled={disabled}
                    onPress={() => handlePreset(amt)}
                    style={[
                      styles.presetChip,
                      disabled && styles.presetChipDisabled,
                    ]}
                  >
                    <Text
                      style={[
                        styles.presetText,
                        disabled && styles.presetTextDisabled,
                      ]}
                    >
                      {formatNgn(amt)}
                    </Text>
                  </Pressable>
                );
              })}

              <Pressable
                disabled={maxWithdrawable < MIN_WITHDRAWAL_NGN}
                onPress={() => handlePreset(maxWithdrawable)}
                style={[
                  styles.presetChip,
                  styles.presetMax,
                  maxWithdrawable < MIN_WITHDRAWAL_NGN &&
                    styles.presetChipDisabled,
                ]}
              >
                <Text
                  style={[
                    styles.presetText,
                    { color: "#065F46" },
                    maxWithdrawable < MIN_WITHDRAWAL_NGN &&
                      styles.presetTextDisabled,
                  ]}
                >
                  Max
                </Text>
              </Pressable>
            </View>

            {/* Summary Breakdown */}
            <View style={styles.summaryCard}>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryKey}>You withdraw</Text>
                <Text style={styles.summaryVal}>
                  {parsedAmount > 0 ? formatNgn(parsedAmount) : "₦0"}
                </Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryKey}>
                  Transfer fee + stamp duty (covered by Senddly)
                </Text>
                <Text style={styles.summaryMuted}>
                  {feeEstimate > 0 ? formatNgn(feeEstimate) : "—"}
                </Text>
              </View>
              <View style={styles.divider} />
              <View style={styles.summaryRow}>
                <Text style={styles.summaryTotalKey}>Your bank receives</Text>
                <Text style={styles.summaryTotalVal}>
                  {parsedAmount >= MIN_WITHDRAWAL_NGN
                    ? formatNgn(parsedAmount)
                    : "₦0"}
                </Text>
              </View>
            </View>

            <Text style={styles.safetyNote}>
              If a bank transfer ever fails or reverses, the full amount returns
              to your Senddly wallet automatically.
            </Text>
          </ScrollView>

          <View style={styles.footer}>
            <Button
              label={
                parsedAmount >= MIN_WITHDRAWAL_NGN
                  ? `Withdraw ${formatNgn(parsedAmount)}`
                  : "Withdraw"
              }
              loading={submitting}
              disabled={!canSubmit}
              onPress={() => void handleSubmit()}
            />
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  root: {
    flex: 1,
    backgroundColor: "#FFFFFF",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#E5E7EB",
  },
  closeBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#F3F4F6",
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: "#0B0F19",
  },
  body: {
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 24,
  },
  destCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    backgroundColor: "#F8FAFC",
    marginBottom: 18,
  },
  destIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#ECFDF5",
    alignItems: "center",
    justifyContent: "center",
  },
  destEyebrow: {
    fontSize: 11,
    color: "#64748B",
    fontWeight: "500",
  },
  destTitle: {
    fontSize: 14,
    fontWeight: "700",
    color: "#0B0F19",
    marginTop: 1,
  },
  destSub: {
    fontSize: 12,
    color: "#475569",
    marginTop: 1,
  },
  balanceRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 20,
  },
  balanceLabel: {
    fontSize: 13,
    color: "#64748B",
    fontWeight: "500",
  },
  balanceValue: {
    fontSize: 15,
    fontWeight: "700",
    color: "#0B0F19",
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: "600",
    color: "#0B0F19",
    marginBottom: 8,
  },
  amountBox: {
    height: 60,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: "#CBD5E1",
    backgroundColor: "#F8FAFC",
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  amountBoxError: {
    borderColor: "#DC2626",
    backgroundColor: "#FEF2F2",
  },
  nairaPrefix: {
    fontSize: 24,
    fontWeight: "700",
    color: "#64748B",
  },
  amountInput: {
    flex: 1,
    fontSize: 28,
    fontWeight: "800",
    color: "#0B0F19",
  },
  validationRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 8,
  },
  validationText: {
    fontSize: 12,
    color: "#DC2626",
    fontWeight: "500",
  },
  presetsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 14,
    marginBottom: 22,
  },
  presetChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    backgroundColor: "#FFFFFF",
  },
  presetMax: {
    backgroundColor: "#ECFDF5",
    borderColor: "#A7F3D0",
  },
  presetChipDisabled: {
    opacity: 0.4,
  },
  presetText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#0B0F19",
  },
  presetTextDisabled: {
    color: "#94A3B8",
  },
  summaryCard: {
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    backgroundColor: "#F8FAFC",
    gap: 10,
  },
  summaryRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  summaryKey: {
    fontSize: 12,
    color: "#64748B",
    fontWeight: "500",
  },
  summaryVal: {
    fontSize: 13,
    fontWeight: "600",
    color: "#0B0F19",
  },
  summaryMuted: {
    fontSize: 12,
    fontWeight: "600",
    color: "#059669",
  },
  divider: {
    height: 1,
    backgroundColor: "#E5E7EB",
    marginVertical: 2,
  },
  summaryTotalKey: {
    fontSize: 13,
    fontWeight: "700",
    color: "#0B0F19",
  },
  summaryTotalVal: {
    fontSize: 16,
    fontWeight: "800",
    color: "#059669",
  },
  safetyNote: {
    fontSize: 11,
    lineHeight: 16,
    color: "#64748B",
    marginTop: 14,
  },
  footer: {
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderTopWidth: 1,
    borderTopColor: "#E5E7EB",
    backgroundColor: "#FFFFFF",
  },
});