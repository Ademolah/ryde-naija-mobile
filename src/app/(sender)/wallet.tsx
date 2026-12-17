import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ArrowDownLeft, ArrowUpRight, Landmark } from "lucide-react-native";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/Button";

interface WalletData {
  available_balance: number;
  escrow_balance: number;
}

interface Transaction {
  id: string;
  direction: "CREDIT" | "DEBIT";
  amount: number;
  tx_type: string;
  created_at: string;
}

const formatLabel = (txType: string) => {
  switch (txType) {
    case "WALLET_TOPUP":
      return "Wallet deposit";
    case "POD_MERCHANT_ESCROW_CREDIT":
      return "Payment on delivery";
    case "DELIVERY_FEE_CREDIT":
      return "Delivery payout";
    case "BANK_PAYOUT_WITHDRAWAL":
      return "Bank withdrawal";
    case "REFUND_CREDIT":
      return "Refund";
    default:
      return "Wallet transaction";
  }
};

export default function SenderWalletScreen() {
  const [wallet, setWallet] = useState<WalletData | null>(null);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [creatingAccount, setCreatingAccount] = useState(false);

  const loadWallet = useCallback(async () => {
    try {
      const res = await api.get("/wallet/summary");
      setWallet(res.data.data.wallet);
      setTransactions(res.data.data.transactions ?? []);
    } catch {
      // Keep previous state on transient network failure
    }
  }, []);

  useEffect(() => {
    void loadWallet();
  }, [loadWallet]);

  const onRefresh = async () => {
    setRefreshing(true);
    await loadWallet();
    setRefreshing(false);
  };

  const handleProvisionAccount = async () => {
    setCreatingAccount(true);
    try {
      const res = await api.post("/wallet/dva/provision");
      const { bankName, accountNumber } = res.data.data;
      Alert.alert(
        "Bank account ready",
        `Transfer to ${bankName}\nAccount: ${accountNumber}\n\nDeposits reflect automatically.`
      );
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : "Could not create a funding account right now.";
      Alert.alert("Try again", message);
    } finally {
      setCreatingAccount(false);
    }
  };

  const available = Number(wallet?.available_balance ?? 0).toLocaleString("en-NG", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  const held = Number(wallet?.escrow_balance ?? 0).toLocaleString("en-NG", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  return (
    <SafeAreaView className="flex-1 bg-surface">
      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        }
        className="px-6 pt-4"
        contentContainerStyle={{ paddingBottom: 32 }}
      >
        <Text className="font-bold text-2xl tracking-tight text-obsidian mb-6">
          Wallet
        </Text>

        {/* Balance Card */}
        <View className="bg-obsidian rounded-3xl p-5 mb-5">
          <Text className="font-medium text-xs uppercase tracking-wider text-surface/65">
            Available balance
          </Text>
          <Text className="font-bold text-3xl text-surface mt-1.5 tracking-tight">
            ₦{available}
          </Text>
          <View className="mt-5 pt-4 border-t border-surface/10 flex-row items-center justify-between">
            <Text className="font-sans text-xs text-surface/70">
              Pending delivery funds
            </Text>
            <Text className="font-semibold text-sm text-surface">₦{held}</Text>
          </View>
        </View>

        <Button
          label="Get deposit bank account"
          variant="secondary"
          loading={creatingAccount}
          onPress={handleProvisionAccount}
          rightIcon={<Landmark size={17} color="#0B0F19" strokeWidth={1.9} />}
          className="mb-7"
        />

        {/* Transaction History */}
        <Text className="font-semibold text-xs uppercase tracking-wider text-slate-secondary mb-3">
          Recent activity
        </Text>

        {transactions.length === 0 ? (
          <View className="rounded-2xl border border-surface-border bg-surface-subtle p-6 items-center">
            <Text className="font-semibold text-sm text-obsidian">
              No transactions yet
            </Text>
            <Text className="font-sans text-xs text-slate-secondary text-center mt-1">
              Deposits, refunds, and delivery payments will show up here.
            </Text>
          </View>
        ) : (
          <View className="rounded-2xl border border-surface-border overflow-hidden">
            {transactions.map((tx, idx) => {
              const isCredit = tx.direction === "CREDIT";
              return (
                <View
                  key={tx.id}
                  className={`flex-row items-center justify-between px-4 py-3.5 bg-surface ${
                    idx > 0 ? "border-t border-surface-border" : ""
                  }`}
                >
                  <View className="flex-row items-center gap-3">
                    <View className="w-9 h-9 rounded-full bg-surface-subtle border border-surface-border items-center justify-center">
                      {isCredit ? (
                        <ArrowDownLeft size={16} color="#059669" />
                      ) : (
                        <ArrowUpRight size={16} color="#0B0F19" />
                      )}
                    </View>
                    <View>
                      <Text className="font-medium text-sm text-obsidian">
                        {formatLabel(tx.tx_type)}
                      </Text>
                      <Text className="font-sans text-xs text-slate-secondary mt-0.5">
                        {new Date(tx.created_at).toLocaleDateString("en-NG", {
                          day: "numeric",
                          month: "short",
                        })}
                      </Text>
                    </View>
                  </View>
                  <Text
                    className={`font-semibold text-sm ${
                      isCredit ? "text-emerald-brand" : "text-obsidian"
                    }`}
                  >
                    {isCredit ? "+" : "-"}₦
                    {Number(tx.amount).toLocaleString("en-NG")}
                  </Text>
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}