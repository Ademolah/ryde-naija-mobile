import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  ArrowLeft,
  Building2,
  Check,
  ChevronDown,
  Landmark,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react-native";
import { api } from "@/lib/api";
import { toast } from "@/lib/feedback";
import { Button } from "@/components/ui/Button";

export interface NigerianBank {
  name: string;
  code: string;
  slug: string;
}

export interface SavedBankAccount {
  accountNumber: string;
  accountLast4: string;
  bankCode: string;
  bankName: string | null;
  accountName: string | null;
  nameMatch: "MATCHED" | "MISMATCH_REVIEW";
  verifiedAt: string | null;
}

interface ResolvePreview {
  accountNumber: string;
  bankCode: string;
  accountName: string;
  nameMatch: "MATCHED" | "MISMATCH_REVIEW";
}

interface BankAccountModalProps {
  visible: boolean;
  existingAccount: SavedBankAccount | null;
  onClose: () => void;
  onSaved: (account: SavedBankAccount) => void;
  isRider?: boolean;
  isKycVerified?: boolean;
}

function extractApiError(err: unknown, fallback: string): string {
  const data = (
    err as {
      response?: {
        data?: { message?: string; error?: { message?: string } };
      };
    }
  )?.response?.data;
  if (data?.message) return data.message;
  if (data?.error?.message) return data.error.message;
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

export function BankAccountModal({
  visible,
  existingAccount,
  onClose,
  onSaved,
  isRider = true,
  isKycVerified = true,
}: BankAccountModalProps) {
  const [mode, setMode] = useState<"form" | "picker">("form");
  const [banks, setBanks] = useState<NigerianBank[]>([]);
  const [loadingBanks, setLoadingBanks] = useState(false);
  const [banksError, setBanksError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");

  const [selectedBank, setSelectedBank] = useState<NigerianBank | null>(null);
  const [accountNumber, setAccountNumber] = useState("");
  const [resolving, setResolving] = useState(false);
  const [resolveError, setResolveError] = useState<string | null>(null);
  const [resolved, setResolved] = useState<ResolvePreview | null>(null);
  const [saving, setSaving] = useState(false);

  const resolveSeqRef = useRef(0);
  const banksLoadedRef = useRef(false);

  const loadBanks = useCallback(async (force = false) => {
    if (banksLoadedRef.current && !force) return;
    setLoadingBanks(true);
    setBanksError(null);
    try {
      const res = await api.get("/wallet/banks");
      const items = (res.data?.data ?? []) as NigerianBank[];
      setBanks(items);
      banksLoadedRef.current = items.length > 0;
    } catch (err) {
      setBanksError(
        extractApiError(err, "Could not load Nigerian banks. Tap retry.")
      );
    } finally {
      setLoadingBanks(false);
    }
  }, []);

  useEffect(() => {
    if (!visible) {
      resolveSeqRef.current += 1;
      setMode("form");
      setSearchQuery("");
      setResolveError(null);
      setResolving(false);
      return;
    }

    setAccountNumber(existingAccount?.accountNumber ?? "");
    if (existingAccount?.bankCode) {
      setSelectedBank({
        code: existingAccount.bankCode,
        name: existingAccount.bankName ?? "Saved Bank",
        slug: existingAccount.bankCode,
      });
    } else {
      setSelectedBank(null);
    }
    setResolved(null);
    void loadBanks(false);
  }, [visible, existingAccount, loadBanks]);

  // Sync saved bank label once bank list finishes loading
  useEffect(() => {
    if (!visible || !selectedBank || banks.length === 0) return;
    const match = banks.find((b) => b.code === selectedBank.code);
    if (match && match.name !== selectedBank.name) {
      setSelectedBank(match);
    }
  }, [visible, banks, selectedBank]);

  const resolveAccount = useCallback(
    async (acct: string, bankCode: string) => {
      const seq = ++resolveSeqRef.current;
      setResolving(true);
      setResolveError(null);
      setResolved(null);

      try {
        const res = await api.post("/wallet/bank-account/resolve", {
          accountNumber: acct,
          bankCode,
        });
        if (seq !== resolveSeqRef.current) return;

        const data = res.data?.data as ResolvePreview | undefined;
        if (!data?.accountName) {
          setResolveError("Bank did not return an account name.");
          return;
        }
        setResolved(data);
      } catch (err) {
        if (seq !== resolveSeqRef.current) return;
        setResolveError(
          extractApiError(
            err,
            "Could not verify this account number with the selected bank."
          )
        );
      } finally {
        if (seq === resolveSeqRef.current) {
          setResolving(false);
        }
      }
    },
    []
  );

  // Auto-resolve once bank + 10-digit NUBAN are entered
  useEffect(() => {
    if (!visible || mode !== "form") return;

    const cleanAcct = accountNumber.trim();
    if (!selectedBank || cleanAcct.length !== 10) {
      resolveSeqRef.current += 1;
      setResolved(null);
      setResolveError(null);
      setResolving(false);
      return;
    }

    const timer = setTimeout(() => {
      void resolveAccount(cleanAcct, selectedBank.code);
    }, 400);

    return () => clearTimeout(timer);
  }, [visible, mode, selectedBank, accountNumber, resolveAccount]);

  const filteredBanks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return banks;
    return banks.filter((b) => b.name.toLowerCase().includes(q));
  }, [banks, searchQuery]);

  const handleSave = async () => {
    if (!selectedBank || accountNumber.length !== 10 || !resolved) return;

    setSaving(true);
    try {
      const res = await api.post("/wallet/bank-account", {
        accountNumber,
        bankCode: selectedBank.code,
        bankName: selectedBank.name,
      });
      const saved = res.data?.data as SavedBankAccount;

      if (saved.nameMatch === "MISMATCH_REVIEW" && isRider) {
        toast.warning(
          "Account saved for review",
          "Account name differs from your NIN name. Instant payouts remain paused until reviewed."
        );
      } else {
        toast.success(
          "Bank account verified",
          `${saved.bankName ?? selectedBank.name} •••• ${saved.accountLast4} is ready for payouts.`
        );
      }

      onSaved(saved);
      onClose();
    } catch (err) {
      toast.error(
        "Could not save bank account",
        extractApiError(err, "Please check your details and try again.")
      );
    } finally {
      setSaving(false);
    }
  };

  const canSave =
    Boolean(selectedBank) &&
    accountNumber.length === 10 &&
    Boolean(resolved) &&
    !resolving &&
    !saving;

  const infoCopy = isRider
    ? "For payout security, your bank account name is automatically checked against your verified NIN legal name."
    : isKycVerified
      ? "Used for Pay-on-Delivery item settlements and wallet withdrawals. We check the account name against your profile."
      : "Add a Nigerian bank account to receive Pay-on-Delivery sales proceeds and withdraw wallet refunds.";

  const matchBadgeCopy = isKycVerified
    ? isRider
      ? "Matches your verified NIN"
      : "Matches your profile name"
    : "Matches your account name";

  const mismatchTitle = isRider
    ? "Name mismatch — review required"
    : "Account name differs from profile";

  const mismatchDesc = isRider
    ? "This account name does not match your NIN record. You can save it, but instant withdrawals stay paused until corrected or reviewed."
    : "Business or store accounts can still be saved for PoD settlements. Double-check that this account belongs to you before saving.";

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={() => {
        if (mode === "picker") {
          setMode("form");
        } else {
          onClose();
        }
      }}
    >
      <SafeAreaView style={styles.root} edges={["top", "bottom"]}>
        <StatusBar barStyle="dark-content" />

        {/* Header */}
        <View style={styles.header}>
          <Pressable
            onPress={() => (mode === "picker" ? setMode("form") : onClose())}
            style={styles.iconBtn}
            accessibilityLabel={mode === "picker" ? "Back" : "Close"}
          >
            {mode === "picker" ? (
              <ArrowLeft size={20} color="#0B0F19" strokeWidth={2.2} />
            ) : (
              <X size={20} color="#0B0F19" strokeWidth={2.2} />
            )}
          </Pressable>

          <Text style={styles.headerTitle}>
            {mode === "picker"
              ? "Select bank"
              : existingAccount
                ? "Update payout bank"
                : "Add payout bank"}
          </Text>

          <View style={{ width: 40 }} />
        </View>

        {mode === "picker" ? (
          <View style={styles.pickerBody}>
            <View style={styles.searchWrap}>
              <Search size={17} color="#64748B" strokeWidth={2.2} />
              <TextInput
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Search Nigerian banks (e.g. GTBank, OPay)"
                placeholderTextColor="#94A3B8"
                style={styles.searchInput}
                autoCorrect={false}
              />
              {searchQuery.length > 0 ? (
                <Pressable onPress={() => setSearchQuery("")} hitSlop={8}>
                  <X size={16} color="#64748B" />
                </Pressable>
              ) : null}
            </View>

            {loadingBanks ? (
              <View style={styles.centerState}>
                <ActivityIndicator size="small" color="#059669" />
                <Text style={styles.centerText}>Loading Nigerian banks...</Text>
              </View>
            ) : banksError ? (
              <View style={styles.centerState}>
                <Text style={styles.errorText}>{banksError}</Text>
                <Pressable
                  onPress={() => void loadBanks(true)}
                  style={styles.retryPill}
                >
                  <RefreshCw size={14} color="#0B0F19" strokeWidth={2.2} />
                  <Text style={styles.retryPillText}>Retry</Text>
                </Pressable>
              </View>
            ) : (
              <FlatList
                data={filteredBanks}
                keyExtractor={(item) => item.code}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={styles.bankListContent}
                ListEmptyComponent={
                  <View style={styles.centerState}>
                    <Landmark size={24} color="#94A3B8" strokeWidth={1.8} />
                    <Text style={styles.centerText}>
                      No banks match "{searchQuery}"
                    </Text>
                  </View>
                }
                renderItem={({ item }) => {
                  const active = selectedBank?.code === item.code;
                  return (
                    <Pressable
                      onPress={() => {
                        setSelectedBank(item);
                        setMode("form");
                        setSearchQuery("");
                      }}
                      style={[
                        styles.bankRow,
                        active && styles.bankRowActive,
                      ]}
                    >
                      <View style={styles.bankIconWrap}>
                        <Building2
                          size={18}
                          color={active ? "#059669" : "#475569"}
                          strokeWidth={2}
                        />
                      </View>
                      <Text
                        style={[
                          styles.bankRowName,
                          active && styles.bankRowNameActive,
                        ]}
                        numberOfLines={1}
                      >
                        {item.name}
                      </Text>
                      {active ? (
                        <Check size={18} color="#059669" strokeWidth={2.5} />
                      ) : null}
                    </Pressable>
                  );
                }}
              />
            )}
          </View>
        ) : (
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : undefined}
            style={styles.formRoot}
          >
            <View style={styles.formBody}>
              <View style={styles.infoBanner}>
                <ShieldCheck size={17} color="#059669" strokeWidth={2.2} />
                <Text style={styles.infoBannerText}>{infoCopy}</Text>
              </View>

              {/* Bank Selector */}
              <Text style={styles.fieldLabel}>Bank name</Text>
              <Pressable
                onPress={() => setMode("picker")}
                style={styles.selectorBox}
              >
                <View style={styles.selectorLeft}>
                  <Building2
                    size={18}
                    color={selectedBank ? "#0B0F19" : "#94A3B8"}
                    strokeWidth={2}
                  />
                  <Text
                    style={
                      selectedBank
                        ? styles.selectorValue
                        : styles.selectorPlaceholder
                    }
                    numberOfLines={1}
                  >
                    {selectedBank ? selectedBank.name : "Choose a Nigerian bank"}
                  </Text>
                </View>
                <ChevronDown size={18} color="#64748B" strokeWidth={2.2} />
              </Pressable>

              {/* NUBAN Input */}
              <Text style={[styles.fieldLabel, { marginTop: 18 }]}>
                10-digit account number (NUBAN)
              </Text>
              <TextInput
                value={accountNumber}
                onChangeText={(text) =>
                  setAccountNumber(text.replace(/\D/g, "").slice(0, 10))
                }
                placeholder="0123456789"
                placeholderTextColor="#94A3B8"
                keyboardType="number-pad"
                maxLength={10}
                style={styles.nubanInput}
              />
              <Text style={styles.counterText}>
                {accountNumber.length}/10 digits
              </Text>

              {/* Live Name Verification State */}
              {resolving ? (
                <View style={styles.resolvingCard}>
                  <ActivityIndicator size="small" color="#059669" />
                  <Text style={styles.resolvingText}>
                    Verifying account name with Paystack...
                  </Text>
                </View>
              ) : null}

              {!resolving && resolveError ? (
                <View style={styles.errorCard}>
                  <View style={styles.errorCardTop}>
                    <ShieldAlert size={17} color="#DC2626" strokeWidth={2.2} />
                    <Text style={styles.errorCardTitle}>
                      Verification failed
                    </Text>
                  </View>
                  <Text style={styles.errorCardDesc}>{resolveError}</Text>
                  {selectedBank && accountNumber.length === 10 ? (
                    <Pressable
                      onPress={() =>
                        void resolveAccount(accountNumber, selectedBank.code)
                      }
                      style={styles.recheckBtn}
                    >
                      <RefreshCw size={13} color="#0B0F19" strokeWidth={2.2} />
                      <Text style={styles.recheckBtnText}>Try again</Text>
                    </Pressable>
                  ) : null}
                </View>
              ) : null}

              {!resolving && resolved ? (
                <View
                  style={[
                    styles.resolvedCard,
                    resolved.nameMatch === "MATCHED"
                      ? styles.resolvedMatched
                      : styles.resolvedMismatch,
                  ]}
                >
                  <View style={styles.resolvedTop}>
                    {resolved.nameMatch === "MATCHED" ? (
                      <ShieldCheck size={18} color="#059669" strokeWidth={2.3} />
                    ) : (
                      <ShieldAlert size={18} color="#D97706" strokeWidth={2.3} />
                    )}
                    <Text
                      style={[
                        styles.resolvedBadge,
                        resolved.nameMatch === "MATCHED"
                          ? { color: "#065F46" }
                          : { color: "#92400E" },
                      ]}
                    >
                      {resolved.nameMatch === "MATCHED"
                        ? matchBadgeCopy
                        : mismatchTitle}
                    </Text>
                  </View>

                  <Text style={styles.resolvedName}>{resolved.accountName}</Text>
                  <Text
                    style={[
                      styles.resolvedNote,
                      resolved.nameMatch === "MATCHED"
                        ? { color: "#047857" }
                        : { color: "#92400E" },
                    ]}
                  >
                    {resolved.nameMatch === "MATCHED"
                      ? "Instant withdrawals will be enabled immediately once saved."
                      : mismatchDesc}
                  </Text>
                </View>
              ) : null}
            </View>

            <View style={styles.footer}>
              <Button
                label="Save payout account"
                loading={saving}
                disabled={!canSave}
                onPress={handleSave}
              />
            </View>
          </KeyboardAvoidingView>
        )}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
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
  iconBtn: {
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
  formRoot: {
    flex: 1,
    justifyContent: "space-between",
  },
  formBody: {
    flex: 1,
    paddingHorizontal: 20,
    paddingTop: 20,
  },
  infoBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    padding: 13,
    borderRadius: 14,
    backgroundColor: "#ECFDF5",
    borderWidth: 1,
    borderColor: "#A7F3D0",
    marginBottom: 22,
  },
  infoBannerText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    color: "#065F46",
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: "600",
    color: "#0B0F19",
    marginBottom: 8,
  },
  selectorBox: {
    height: 52,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    backgroundColor: "#F8FAFC",
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  selectorLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flex: 1,
    paddingRight: 8,
  },
  selectorValue: {
    fontSize: 15,
    fontWeight: "600",
    color: "#0B0F19",
    flex: 1,
  },
  selectorPlaceholder: {
    fontSize: 15,
    color: "#94A3B8",
    flex: 1,
  },
  nubanInput: {
    height: 52,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    backgroundColor: "#F8FAFC",
    paddingHorizontal: 14,
    fontSize: 17,
    fontWeight: "700",
    color: "#0B0F19",
    letterSpacing: 1.4,
  },
  counterText: {
    fontSize: 11,
    color: "#64748B",
    marginTop: 6,
  },
  resolvingCard: {
    marginTop: 18,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    backgroundColor: "#F8FAFC",
  },
  resolvingText: {
    fontSize: 13,
    color: "#475569",
    fontWeight: "500",
  },
  errorCard: {
    marginTop: 18,
    padding: 14,
    borderRadius: 14,
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
  },
  errorCardTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  errorCardTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: "#991B1B",
  },
  errorCardDesc: {
    fontSize: 12,
    lineHeight: 17,
    color: "#B91C1C",
    marginTop: 4,
  },
  recheckBtn: {
    marginTop: 10,
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#FCA5A5",
  },
  recheckBtnText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#0B0F19",
  },
  resolvedCard: {
    marginTop: 18,
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
  },
  resolvedMatched: {
    backgroundColor: "#ECFDF5",
    borderColor: "#A7F3D0",
  },
  resolvedMismatch: {
    backgroundColor: "#FFFBEB",
    borderColor: "#FDE68A",
  },
  resolvedTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  resolvedBadge: {
    fontSize: 12,
    fontWeight: "700",
  },
  resolvedName: {
    fontSize: 18,
    fontWeight: "800",
    color: "#0B0F19",
    marginTop: 8,
    letterSpacing: -0.2,
  },
  resolvedNote: {
    fontSize: 12,
    lineHeight: 17,
    marginTop: 5,
  },
  footer: {
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderTopWidth: 1,
    borderTopColor: "#E5E7EB",
    backgroundColor: "#FFFFFF",
  },
  pickerBody: {
    flex: 1,
  },
  searchWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    margin: 16,
    paddingHorizontal: 14,
    height: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    backgroundColor: "#F8FAFC",
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: "#0B0F19",
  },
  bankListContent: {
    paddingHorizontal: 16,
    paddingBottom: 24,
  },
  bankRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 13,
    paddingHorizontal: 12,
    borderRadius: 12,
    marginBottom: 4,
  },
  bankRowActive: {
    backgroundColor: "#ECFDF5",
  },
  bankIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#F1F5F9",
    alignItems: "center",
    justifyContent: "center",
  },
  bankRowName: {
    flex: 1,
    fontSize: 14,
    fontWeight: "600",
    color: "#0B0F19",
  },
  bankRowNameActive: {
    color: "#065F46",
    fontWeight: "700",
  },
  centerState: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
    paddingVertical: 48,
    gap: 10,
  },
  centerText: {
    fontSize: 13,
    color: "#64748B",
    textAlign: "center",
  },
  errorText: {
    fontSize: 13,
    color: "#B91C1C",
    textAlign: "center",
  },
  retryPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    backgroundColor: "#FFFFFF",
    marginTop: 4,
  },
  retryPillText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#0B0F19",
  },
});