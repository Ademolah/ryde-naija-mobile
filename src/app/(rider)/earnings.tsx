import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect } from "expo-router";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronRight,
  Clock,
  Landmark,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Wallet,
} from "lucide-react-native";
import { api } from "@/lib/api";
import { toast } from "@/lib/feedback";
import { getSocket } from "@/lib/socket";

import { WithdrawModal } from "../../components/WithdrawalModal";
import { BankAccountModal, type SavedBankAccount, } from "../../components/BankAccountModal";

interface WalletData {
  id: string;
  available_balance: number | string;
  escrow_balance: number | string;
  currency: string;
  is_frozen: boolean;
}

interface LedgerTx {
  id: string;
  direction: "CREDIT" | "DEBIT";
  amount: number | string;
  tx_type: string;
  reference: string;
  created_at: string;
}

interface PayoutRequestRow {
  id: string;
  reference: string;
  amount_kobo: number;
  transfer_fee_kobo: number;
  bank_name: string | null;
  bank_code: string;
  account_number: string;
  account_name: string;
  status:
    | "RESERVED"
    | "PENDING_APPROVAL"
    | "PENDING_OTP"
    | "PROCESSING"
    | "SUCCESS"
    | "FAILED"
    | "REVERSED";
  failure_reason: string | null;
  created_at: string;
  processed_at: string | null;
}

function toAmount(value: unknown): number {
  const num = Number(value);
  return Number.isFinite(num) ? num : 0;
}

function formatNgn(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `₦${safe.toLocaleString("en-NG", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-NG", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const TX_LABELS: Record<string, string> = {
  WALLET_TOPUP: "Wallet top-up",
  DELIVERY_ESCROW_HOLD: "Escrow hold",
  DELIVERY_FEE_CREDIT: "Delivery earnings",
  PLATFORM_COMMISSION_DEBIT: "Platform fee",
  POD_MERCHANT_ESCROW_CREDIT: "PoD item settlement",
  FLEET_REMITTANCE_SPLIT: "Fleet remittance split",
  BANK_PAYOUT_WITHDRAWAL: "Bank withdrawal",
  CANCELLATION_COMPENSATION: "Cancellation payout",
  REFUND_CREDIT: "Refund credit",
  PAYOUT_REVERSAL_CREDIT: "Withdrawal reversed",
  REVERSAL_DEBIT: "Reversal adjustment",
  CHARGEBACK_RESERVE_DEBIT: "Chargeback reserve",
};

function getPayoutBadge(status: PayoutRequestRow["status"]): {
  label: string;
  bg: string;
  fg: string;
} {
  switch (status) {
    case "SUCCESS":
      return { label: "Paid", bg: "#ECFDF5", fg: "#065F46" };
    case "FAILED":
      return { label: "Failed", bg: "#FEE2E2", fg: "#991B1B" };
    case "REVERSED":
      return { label: "Reversed", bg: "#FEF3C7", fg: "#92400E" };
    case "PENDING_OTP":
    case "PENDING_APPROVAL":
      return { label: "Awaiting approval", bg: "#FEF3C7", fg: "#92400E" };
    case "RESERVED":
    case "PROCESSING":
    default:
      return { label: "Processing", bg: "#EFF6FF", fg: "#1D4ED8" };
  }
}

export default function RiderEarningsScreen() {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [wallet, setWallet] = useState<WalletData | null>(null);
  const [bankAccount, setBankAccount] = useState<SavedBankAccount | null>(null);
  const [transactions, setTransactions] = useState<LedgerTx[]>([]);
  const [payoutRequests, setPayoutRequests] = useState<PayoutRequestRow[]>([]);
  const [activeTab, setActiveTab] = useState<"transactions" | "payouts">(
    "transactions"
  );

  const [bankModalOpen, setBankModalOpen] = useState(false);
  const [withdrawModalOpen, setWithdrawModalOpen] = useState(false);

  const availableBalance = toAmount(wallet?.available_balance);
  const escrowBalance = toAmount(wallet?.escrow_balance);
  const isFrozen = Boolean(wallet?.is_frozen);

  const loadSummary = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await api.get("/wallet/summary");
      const data = (res.data?.data ?? {}) as {
        wallet?: WalletData | null;
        transactions?: LedgerTx[];
        payoutRequests?: PayoutRequestRow[];
        bankAccount?: SavedBankAccount | null;
      };
      setWallet(data.wallet ?? null);
      setTransactions(data.transactions ?? []);
      setPayoutRequests(data.payoutRequests ?? []);
      setBankAccount(data.bankAccount ?? null);
    } catch {
      if (!silent) {
        toast.warning(
          "Could not refresh earnings",
          "Pull down to try again."
        );
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadSummary(wallet !== null);
    }, [loadSummary, wallet !== null])
  );

  // Live payout completion / reversal updates from backend webhook
  useEffect(() => {
    let active = true;
    let socketRef: Awaited<ReturnType<typeof getSocket>> | null = null;

    const onPayoutUpdated = (payload: {
      reference: string;
      status: string;
      amountNgn: number;
      reason?: string;
      refundedToWallet?: boolean;
    }) => {
      if (!active) return;

      if (payload.status === "SUCCESS") {
        toast.success(
          "Payout sent",
          `${formatNgn(payload.amountNgn)} has been transferred to your bank.`
        );
      } else if (payload.refundedToWallet) {
        toast.warning(
          "Payout reversed",
          `${formatNgn(payload.amountNgn)} was returned to your Senddly wallet.`
        );
      }

      void loadSummary(true);
    };

    const attach = async () => {
      const socket = await getSocket();
      if (!active) return;
      socketRef = socket;
      socket.off("wallet:payout_updated", onPayoutUpdated);
      socket.on("wallet:payout_updated", onPayoutUpdated);
    };

    void attach();
    return () => {
      active = false;
      if (socketRef) {
        socketRef.off("wallet:payout_updated", onPayoutUpdated);
      }
    };
  }, [loadSummary]);

  const handleRefresh = useCallback(() => {
    setRefreshing(true);
    void loadSummary(true);
  }, [loadSummary]);

  const handleWithdrawPress = () => {
    if (isFrozen) {
      toast.warning(
        "Wallet frozen",
        "Your wallet is under review. Contact Senddly Support for help."
      );
      return;
    }
    if (!bankAccount) {
      toast.info(
        "Add bank account first",
        "Verify your Nigerian bank account to withdraw earnings."
      );
      setBankModalOpen(true);
      return;
    }
    if (bankAccount.nameMatch === "MISMATCH_REVIEW") {
      toast.warning(
        "Bank name mismatch",
        "Update your bank account to one matching your verified NIN name."
      );
      setBankModalOpen(true);
      return;
    }
    if (availableBalance < 500) {
      toast.info(
        "Minimum withdrawal is ₦500",
        "Complete more deliveries to reach ₦500."
      );
      return;
    }
    setWithdrawModalOpen(true);
  };

  if (loading && !wallet) {
    return (
      <SafeAreaView style={styles.loadingRoot}>
        <StatusBar barStyle="dark-content" />
        <ActivityIndicator size="small" color="#059669" />
      </SafeAreaView>
    );
  }

  const withdrawBtnLabel = !bankAccount
    ? "Add bank to withdraw"
    : bankAccount.nameMatch === "MISMATCH_REVIEW"
      ? "Resolve bank name"
      : "Withdraw to bank";

  return (
    <SafeAreaView style={styles.root} edges={["top"]}>
      <StatusBar barStyle="dark-content" />
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor="#059669"
            colors={["#059669"]}
          />
        }
      >
        <Text style={styles.pageTitle}>Earnings</Text>

        {/* Balance Hero Card */}
        <View style={styles.heroCard}>
          <View style={styles.heroTopRow}>
            <Text style={styles.heroEyebrow}>AVAILABLE BALANCE</Text>
            {isFrozen ? (
              <View style={styles.frozenPill}>
                <Lock size={11} color="#FCA5A5" strokeWidth={2.4} />
                <Text style={styles.frozenPillText}>Frozen</Text>
              </View>
            ) : null}
          </View>

          <Text style={styles.heroBalance}>{formatNgn(availableBalance)}</Text>

          {escrowBalance > 0 ? (
            <View style={styles.escrowStrip}>
              <Clock size={13} color="#A7F3D0" strokeWidth={2.2} />
              <Text style={styles.escrowText}>
                {formatNgn(escrowBalance)} pending in escrow
              </Text>
            </View>
          ) : null}

          <Pressable
            onPress={handleWithdrawPress}
            style={[
              styles.withdrawCta,
              isFrozen && { opacity: 0.55 },
            ]}
          >
            <ArrowUpRight size={17} color="#0B0F19" strokeWidth={2.4} />
            <Text style={styles.withdrawCtaText}>{withdrawBtnLabel}</Text>
          </Pressable>
        </View>

        {/* Saved Payout Bank Card */}
        <Pressable
          onPress={() => setBankModalOpen(true)}
          style={styles.bankCard}
        >
          <View
            style={[
              styles.bankCardIcon,
              bankAccount
                ? bankAccount.nameMatch === "MATCHED"
                  ? { backgroundColor: "#ECFDF5" }
                  : { backgroundColor: "#FEF3C7" }
                : { backgroundColor: "#F1F5F9" },
            ]}
          >
            <Landmark
              size={19}
              color={
                bankAccount
                  ? bankAccount.nameMatch === "MATCHED"
                    ? "#059669"
                    : "#D97706"
                  : "#475569"
              }
              strokeWidth={2.1}
            />
          </View>

          <View style={styles.bankCardBody}>
            {bankAccount ? (
              <>
                <View style={styles.bankNameLine}>
                  <Text style={styles.bankCardTitle} numberOfLines={1}>
                    {bankAccount.bankName ?? "Bank"} · ••••{" "}
                    {bankAccount.accountLast4}
                  </Text>
                </View>
                <Text style={styles.bankCardSub} numberOfLines={1}>
                  {bankAccount.accountName ?? "Verified account"}
                </Text>
                <View style={styles.matchRow}>
                  {bankAccount.nameMatch === "MATCHED" ? (
                    <>
                      <ShieldCheck size={12} color="#059669" strokeWidth={2.4} />
                      <Text style={styles.matchTextOk}>
                        NIN name verified · instant payouts on
                      </Text>
                    </>
                  ) : (
                    <>
                      <ShieldAlert size={12} color="#D97706" strokeWidth={2.4} />
                      <Text style={styles.matchTextWarn}>
                        Name mismatch — update to enable withdrawals
                      </Text>
                    </>
                  )}
                </View>
              </>
            ) : (
              <>
                <Text style={styles.bankCardTitle}>Add payout bank account</Text>
                <Text style={styles.bankCardSub}>
                  Link a Nigerian bank account matching your NIN to withdraw
                  earnings.
                </Text>
              </>
            )}
          </View>

          <ChevronRight size={18} color="#94A3B8" strokeWidth={2.2} />
        </Pressable>

        {/* Daily Fee Cap Card */}
        <View style={styles.capCard}>
          <Text style={styles.capTitle}>₦3,500 daily fee cap</Text>
          <Text style={styles.capDesc}>
            Once your daily platform fees reach ₦3,500, you keep 100% of every
            remaining delivery fee until midnight.
          </Text>
        </View>

        {/* Segmented History Tabs */}
        <View style={styles.tabBar}>
          <Pressable
            onPress={() => setActiveTab("transactions")}
            style={[
              styles.tabItem,
              activeTab === "transactions" && styles.tabItemActive,
            ]}
          >
            <Text
              style={[
                styles.tabText,
                activeTab === "transactions" && styles.tabTextActive,
              ]}
            >
              Transactions
            </Text>
          </Pressable>

          <Pressable
            onPress={() => setActiveTab("payouts")}
            style={[
              styles.tabItem,
              activeTab === "payouts" && styles.tabItemActive,
            ]}
          >
            <Text
              style={[
                styles.tabText,
                activeTab === "payouts" && styles.tabTextActive,
              ]}
            >
              Payouts
              {payoutRequests.length > 0 ? ` (${payoutRequests.length})` : ""}
            </Text>
          </Pressable>
        </View>

        {/* History Content */}
        {activeTab === "transactions" ? (
          transactions.length === 0 ? (
            <View style={styles.emptyCard}>
              <Wallet size={24} color="#94A3B8" strokeWidth={1.8} />
              <Text style={styles.emptyTitle}>No transactions yet</Text>
              <Text style={styles.emptySub}>
                Completed delivery earnings and withdrawals will appear here.
              </Text>
            </View>
          ) : (
            <View style={styles.listCard}>
              {transactions.map((tx, idx) => {
                const isCredit = tx.direction === "CREDIT";
                const label = TX_LABELS[tx.tx_type] ?? tx.tx_type;
                return (
                  <View
                    key={tx.id}
                    style={[
                      styles.listRow,
                      idx > 0 && styles.listRowBorder,
                    ]}
                  >
                    <View
                      style={[
                        styles.rowIcon,
                        isCredit
                          ? { backgroundColor: "#ECFDF5" }
                          : { backgroundColor: "#F1F5F9" },
                      ]}
                    >
                      {isCredit ? (
                        <ArrowDownLeft
                          size={16}
                          color="#059669"
                          strokeWidth={2.3}
                        />
                      ) : (
                        <ArrowUpRight
                          size={16}
                          color="#475569"
                          strokeWidth={2.3}
                        />
                      )}
                    </View>

                    <View style={{ flex: 1, paddingRight: 10 }}>
                      <Text style={styles.rowTitle} numberOfLines={1}>
                        {label}
                      </Text>
                      <Text style={styles.rowSub} numberOfLines={1}>
                        {formatShortDate(tx.created_at)}
                      </Text>
                    </View>

                    <Text
                      style={[
                        styles.rowAmount,
                        isCredit ? { color: "#059669" } : { color: "#0B0F19" },
                      ]}
                    >
                      {isCredit ? "+" : "-"}
                      {formatNgn(toAmount(tx.amount))}
                    </Text>
                  </View>
                );
              })}
            </View>
          )
        ) : payoutRequests.length === 0 ? (
          <View style={styles.emptyCard}>
            <Landmark size={24} color="#94A3B8" strokeWidth={1.8} />
            <Text style={styles.emptyTitle}>No bank payouts yet</Text>
            <Text style={styles.emptySub}>
              Track every bank withdrawal status and reversal here.
            </Text>
          </View>
        ) : (
          <View style={styles.listCard}>
            {payoutRequests.map((p, idx) => {
              const badge = getPayoutBadge(p.status);
              const last4 = p.account_number.slice(-4);
              return (
                <View
                  key={p.id}
                  style={[
                    styles.listRow,
                    styles.payoutRowAlign,
                    idx > 0 && styles.listRowBorder,
                  ]}
                >
                  <View style={{ flex: 1, paddingRight: 10 }}>
                    <Text style={styles.rowTitle} numberOfLines={1}>
                      {p.bank_name ?? "Bank"} · •••• {last4}
                    </Text>
                    <Text style={styles.rowSub} numberOfLines={1}>
                      {formatShortDate(p.created_at)}
                    </Text>
                    {p.failure_reason &&
                    (p.status === "FAILED" || p.status === "REVERSED") ? (
                      <Text style={styles.failureReason} numberOfLines={2}>
                        {p.failure_reason}
                      </Text>
                    ) : null}
                  </View>

                  <View style={styles.payoutRight}>
                    <Text style={styles.rowAmount}>
                      {formatNgn(Number(p.amount_kobo) / 100)}
                    </Text>
                    <View
                      style={[
                        styles.statusBadge,
                        { backgroundColor: badge.bg },
                      ]}
                    >
                      <Text
                        style={[styles.statusBadgeText, { color: badge.fg }]}
                      >
                        {badge.label}
                      </Text>
                    </View>
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>

      <BankAccountModal
        visible={bankModalOpen}
        existingAccount={bankAccount}
        onClose={() => setBankModalOpen(false)}
        onSaved={(saved) => {
          setBankAccount(saved);
          void loadSummary(true);
        }}
      />

      <WithdrawModal
        visible={withdrawModalOpen}
        availableBalance={availableBalance}
        bankAccount={bankAccount}
        onClose={() => setWithdrawModalOpen(false)}
        onSuccess={() => void loadSummary(true)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  loadingRoot: {
    flex: 1,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  root: {
    flex: 1,
    backgroundColor: "#FFFFFF",
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 36,
  },
  pageTitle: {
    fontSize: 26,
    fontWeight: "800",
    color: "#0B0F19",
    letterSpacing: -0.5,
    marginBottom: 18,
  },
  heroCard: {
    backgroundColor: "#0B0F19",
    borderRadius: 24,
    padding: 20,
    marginBottom: 14,
  },
  heroTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  heroEyebrow: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.9,
    color: "rgba(255,255,255,0.6)",
  },
  frozenPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: "rgba(220, 38, 38, 0.2)",
  },
  frozenPillText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#FCA5A5",
  },
  heroBalance: {
    fontSize: 34,
    fontWeight: "800",
    color: "#FFFFFF",
    letterSpacing: -0.8,
    marginTop: 6,
  },
  escrowStrip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 8,
  },
  escrowText: {
    fontSize: 12,
    color: "#A7F3D0",
    fontWeight: "600",
  },
  withdrawCta: {
    marginTop: 18,
    height: 46,
    borderRadius: 13,
    backgroundColor: "#FFFFFF",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  withdrawCtaText: {
    fontSize: 14,
    fontWeight: "700",
    color: "#0B0F19",
  },
  bankCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 15,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    backgroundColor: "#F8FAFC",
    marginBottom: 14,
  },
  bankCardIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
  },
  bankCardBody: {
    flex: 1,
  },
  bankNameLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  bankCardTitle: {
    fontSize: 14,
    fontWeight: "700",
    color: "#0B0F19",
  },
  bankCardSub: {
    fontSize: 12,
    lineHeight: 17,
    color: "#64748B",
    marginTop: 2,
  },
  matchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginTop: 5,
  },
  matchTextOk: {
    fontSize: 11,
    fontWeight: "600",
    color: "#059669",
  },
  matchTextWarn: {
    fontSize: 11,
    fontWeight: "600",
    color: "#B45309",
  },
  capCard: {
    padding: 16,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    backgroundColor: "#F8FAFC",
    marginBottom: 20,
  },
  capTitle: {
    fontSize: 14,
    fontWeight: "700",
    color: "#0B0F19",
  },
  capDesc: {
    fontSize: 12,
    lineHeight: 18,
    color: "#64748B",
    marginTop: 4,
  },
  tabBar: {
    flexDirection: "row",
    backgroundColor: "#F1F5F9",
    borderRadius: 12,
    padding: 4,
    marginBottom: 14,
  },
  tabItem: {
    flex: 1,
    height: 38,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  tabItemActive: {
    backgroundColor: "#FFFFFF",
    elevation: 1,
  },
  tabText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#64748B",
  },
  tabTextActive: {
    color: "#0B0F19",
    fontWeight: "700",
  },
  listCard: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    backgroundColor: "#FFFFFF",
    overflow: "hidden",
  },
  listRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  payoutRowAlign: {
    alignItems: "flex-start",
  },
  listRowBorder: {
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
  },
  rowIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 11,
  },
  rowTitle: {
    fontSize: 14,
    fontWeight: "600",
    color: "#0B0F19",
  },
  rowSub: {
    fontSize: 11,
    color: "#64748B",
    marginTop: 2,
  },
  failureReason: {
    fontSize: 11,
    color: "#B91C1C",
    marginTop: 4,
  },
  rowAmount: {
    fontSize: 14,
    fontWeight: "700",
    color: "#0B0F19",
  },
  payoutRight: {
    alignItems: "flex-end",
    gap: 5,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  statusBadgeText: {
    fontSize: 10,
    fontWeight: "700",
  },
  emptyCard: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    backgroundColor: "#F8FAFC",
    paddingVertical: 32,
    paddingHorizontal: 24,
    alignItems: "center",
    gap: 6,
  },
  emptyTitle: {
    fontSize: 14,
    fontWeight: "700",
    color: "#0B0F19",
    marginTop: 4,
  },
  emptySub: {
    fontSize: 12,
    lineHeight: 17,
    color: "#64748B",
    textAlign: "center",
  },
});