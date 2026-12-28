import { buildSupportMailtoUrl, buildSupportMessage, buildWhatsAppUrl } from "@/lib/support";
import { useCallback, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter, router, type Href } from "expo-router";
import Constants from "expo-constants";
import {
  Bell,
  Building2,
  ChevronRight,
  Clock,
  CreditCard,
  ExternalLink,
  FileText,
  Landmark,
  LifeBuoy,
  LogOut,
  Mail,
  MessageCircle,
  Phone,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Truck,
  Wallet,
} from "lucide-react-native";
import { BankAccountModal } from "@/components/BankAccountModal";
import { ChangeRequestSheet } from "@/components/settings/ChangeRequestSheet";
import { DeleteAccountSheet } from "@/components/settings/DeleteAccountSheet";
import { ProfileEditorSheet } from "@/components/settings/ProfileEditorSheet";
import {
  SUPPORT_CONFIG,
  SectionLabel,
  SettingsDivider,
  SettingsGroup,
  SettingsRow,
  SettingsToggleRow,
  StatusPill,
  extractApiError,
  formatChangeRequestLabel,
  formatNairaExact,
  formatRoleLabel,
  formatShortDate,
  getInitials,
  openExternalUrl,
  primitiveStyles,
} from "@/components/settings/SettingsPrimitives";
import { confirmAction, toast } from "@/lib/feedback";
import {
  fetchSettingsSnapshot,
  removeSavedBankAccount,
  updateSettingsPreferences,
  type ChangeRequestType,
  type DeletionEligibility,
  type OpenChangeRequest,
  type SettingsProfile,
  type SettingsSnapshot,
  type UserPreferences,
} from "@/lib/settings-api";
import { useAuthStore, type VehicleClass } from "@/store/auth.store";

type PrefPatch = Partial<Omit<UserPreferences, "updatedAt">>;

const VEHICLE_CHOICES: Array<{
  key: VehicleClass;
  label: string;
}> = [
  { key: "BIKE", label: "Bike" },
  { key: "MINI_VAN", label: "Mini van" },
  { key: "TRUCK", label: "Truck" },
];

const DEFAULT_ELIGIBILITY: DeletionEligibility = {
  canDelete: true,
  blockers: [],
};

const DEFAULT_RETAINED_NOTICE =
  "Your profile credentials and preferences will be permanently removed. Financial ledger records, completed trip logs, and compliance audit entries may be retained as required by Nigerian financial regulations.";

function getRequestTone(
  status: string
): "neutral" | "amber" | "red" {
  const upper = status.toUpperCase();
  if (upper === "REJECTED" || upper === "DECLINED") return "red";
  if (upper === "PENDING" || upper === "OPEN" || upper === "IN_REVIEW") {
    return "amber";
  }
  return "neutral";
}

function formatStatusLabel(status: string): string {
  return status
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/^\w/, (c) => c.toUpperCase());
}

export default function SenderSettingsScreen() {
  const router = useRouter();
  const authUser = useAuthStore((s) => s.user);
  const authWallet = useAuthStore((s) => s.wallet);
  const patchUser = useAuthStore((s) => s.patchUser);
  const setPreferences = useAuthStore((s) => s.setPreferences);
  const signOut = useAuthStore((s) => s.signOut);

  const [snapshot, setSnapshot] = useState<SettingsSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [failedAvatarUrl, setFailedAvatarUrl] = useState<string | null>(null);
  const [removingBank, setRemovingBank] = useState(false);
  const [profilePressed, setProfilePressed] = useState(false);

  const [profileSheetOpen, setProfileSheetOpen] = useState(false);
  const [bankModalOpen, setBankModalOpen] = useState(false);
  const [changeRequestOpen, setChangeRequestOpen] = useState(false);
  const [changeRequestType, setChangeRequestType] =
    useState<ChangeRequestType>("KYC_CORRECTION");
  const [deleteSheetOpen, setDeleteSheetOpen] = useState(false);

  const hasLoadedRef = useRef(false);
  const prefsRef = useRef<UserPreferences | null>(null);
  const prefSeqRef = useRef(0);

  const loadSnapshot = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setLoadError(null);
      try {
        const data = await fetchSettingsSnapshot();
        hasLoadedRef.current = true;
        prefsRef.current = data.preferences;
        setSnapshot(data);
        setPreferences(data.preferences);
        patchUser({
          first_name: data.profile.firstName,
          last_name: data.profile.lastName,
          full_name: data.profile.fullName,
          kyc_tier: data.profile.kycTier,
          bvn_verified: data.profile.bvnVerified,
          cac_number: data.profile.cacNumber,
          profile_photo_url: data.profile.profilePhotoUrl,
          created_at: data.profile.createdAt ?? undefined,
        });
      } catch (err) {
        const msg = extractApiError(
          err,
          "Could not load your account settings right now."
        );
        if (!hasLoadedRef.current) {
          setLoadError(msg);
        } else if (!silent) {
          toast.warning("Could not refresh settings", "Pull down to retry.");
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [patchUser, setPreferences]
  );

  useFocusEffect(
    useCallback(() => {
      void loadSnapshot(hasLoadedRef.current);
    }, [loadSnapshot])
  );

  const handleRefresh = useCallback(() => {
    setRefreshing(true);
    void loadSnapshot(true);
  }, [loadSnapshot]);

  const fallbackProfile: SettingsProfile = useMemo(() => {
    const fullName = authUser?.full_name ?? "Senddly User";
    const parts = fullName.trim().split(/\s+/).filter(Boolean);
    const kycTier = authUser?.kyc_tier === 2 ? 2 : 1;
    return {
      id: authUser?.id ?? "",
      firstName: authUser?.first_name ?? parts[0] ?? "",
      lastName: authUser?.last_name ?? parts.slice(1).join(" ") ?? "",
      fullName,
      phoneNumber: authUser?.phone_number ?? "",
      email: authUser?.email ?? null,
      role: authUser?.role ?? "SENDER",
      kycTier,
      bvnVerified: Boolean(authUser?.bvn_verified),
      cacNumber: authUser?.cac_number ?? null,
      profilePhotoUrl: authUser?.profile_photo_url ?? null,
      createdAt: authUser?.created_at ?? null,
      nameLocked: kycTier === 2,
    };
  }, [authUser]);

  const profile = snapshot?.profile ?? fallbackProfile;
  const prefs = snapshot?.preferences ?? null;
  const bankAccount = snapshot?.bankAccount ?? null;
  const openRequests = snapshot?.openChangeRequests ?? [];
  const walletAvailable =
    snapshot?.wallet?.availableBalance ??
    (authWallet ? Number(authWallet.available_balance) || 0 : null);
  const walletEscrow =
    snapshot?.wallet?.escrowBalance ??
    (authWallet ? Number(authWallet.escrow_balance) || 0 : 0);
  const walletFrozen =
    snapshot?.wallet?.isFrozen ?? Boolean(authWallet?.is_frozen);

  const allowedChangeTypes: ChangeRequestType[] = profile.nameLocked
    ? ["LEGAL_NAME_CHANGE", "KYC_CORRECTION", "OTHER"]
    : ["KYC_CORRECTION", "OTHER"];

  const showAvatarImage =
    Boolean(profile.profilePhotoUrl) &&
    failedAvatarUrl !== profile.profilePhotoUrl;

  const openChangeRequest = (type: ChangeRequestType) => {
    setChangeRequestType(type);
    setChangeRequestOpen(true);
  };

  const handlePrefPatch = useCallback(
    async (patch: PrefPatch) => {
      const previous = prefsRef.current;
      if (!previous) return;

      const seq = ++prefSeqRef.current;
      const optimistic: UserPreferences = { ...previous, ...patch };
      prefsRef.current = optimistic;
      setPreferences(optimistic);
      setSnapshot((prev) =>
        prev ? { ...prev, preferences: optimistic } : prev
      );

      const rollback: PrefPatch = {};
      if (patch.pushEnabled !== undefined)
        rollback.pushEnabled = previous.pushEnabled;
      if (patch.notifyOrderUpdates !== undefined)
        rollback.notifyOrderUpdates = previous.notifyOrderUpdates;
      if (patch.notifyBiddingOffers !== undefined)
        rollback.notifyBiddingOffers = previous.notifyBiddingOffers;
      if (patch.notifyPayments !== undefined)
        rollback.notifyPayments = previous.notifyPayments;
      if (patch.notifyMarketing !== undefined)
        rollback.notifyMarketing = previous.notifyMarketing;
      if (patch.defaultVehicleClass !== undefined)
        rollback.defaultVehicleClass = previous.defaultVehicleClass;
      if (patch.preferredNavApp !== undefined)
        rollback.preferredNavApp = previous.preferredNavApp;

      try {
        const updated = await updateSettingsPreferences(patch);
        if (seq === prefSeqRef.current) {
          prefsRef.current = updated;
          setPreferences(updated);
          setSnapshot((prev) =>
            prev ? { ...prev, preferences: updated } : prev
          );
        }
      } catch (err) {
        setSnapshot((prev) => {
          if (!prev) return prev;
          const reverted: UserPreferences = {
            ...prev.preferences,
            ...rollback,
          };
          prefsRef.current = reverted;
          setPreferences(reverted);
          return { ...prev, preferences: reverted };
        });
        toast.error(
          "Could not save preference",
          extractApiError(err, "Please try again in a moment.")
        );
      }
    },
    [setPreferences]
  );

  const handleRemoveBank = async () => {
    if (!bankAccount || removingBank) return;
    const result = await confirmAction({
      title: "Remove saved bank?",
      message: `${bankAccount.bankName ?? "This bank"} •••• ${bankAccount.accountLast4} will be unlinked from your Senddly account.`,
      confirmLabel: "Remove bank",
      cancelLabel: "Keep",
      tone: "danger",
    });
    if (!result.confirmed) return;

    setRemovingBank(true);
    try {
      await removeSavedBankAccount();
      setSnapshot((prev) => (prev ? { ...prev, bankAccount: null } : prev));
      toast.success(
        "Bank account removed",
        "You can add a new payout account anytime."
      );
      void loadSnapshot(true);
    } catch (err) {
      toast.error(
        "Could not remove bank",
        extractApiError(err, "Please try again.")
      );
    } finally {
      setRemovingBank(false);
    }
  };

  const handleSignOut = async () => {
    const result = await confirmAction({
      title: "Sign out?",
      message: "You can sign back in anytime with your email or phone number.",
      confirmLabel: "Sign out",
      cancelLabel: "Stay signed in",
      tone: "danger",
    });
    if (!result.confirmed) return;

    await signOut();
    router.replace("/(auth)/onboarding");
  };

  const handleAccountDeleted = async () => {
    setDeleteSheetOpen(false);
    await signOut();
    toast.success(
      "Account deleted",
      "Your Senddly account has been permanently removed."
    );
    router.replace("/(auth)/onboarding");
  };

  const handleProfileSaved = (updated: SettingsProfile) => {
    setSnapshot((prev) => (prev ? { ...prev, profile: updated } : prev));
    patchUser({
      first_name: updated.firstName,
      last_name: updated.lastName,
      full_name: updated.fullName,
    });
  };

  const handleRequestSubmitted = (created: OpenChangeRequest) => {
    setSnapshot((prev) =>
      prev
        ? {
            ...prev,
            openChangeRequests: [
              created,
              ...prev.openChangeRequests.filter((r) => r.id !== created.id),
            ],
          }
        : prev
    );
  };

  const appVersion = Constants.expoConfig?.version ?? "1.0.0";
  const accountMeta = [
    formatRoleLabel(profile.role),
    profile.kycTier === 2 ? "Tier 2 Verified" : "Tier 1",
    profile.createdAt ? `Since ${formatShortDate(profile.createdAt)}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  if (loading && !snapshot) {
    return (
      <SafeAreaView style={styles.loadingRoot} edges={["top"]}>
        <StatusBar barStyle="dark-content" />
        <ActivityIndicator size="small" color="#0B0F19" />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.root} edges={["top"]}>
      <StatusBar barStyle="dark-content" />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor="#0B0F19"
            colors={["#0B0F19"]}
          />
        }
      >
        <View style={styles.pageHeader}>
          <Text style={styles.pageTitle}>Settings</Text>
        </View>

        {loadError && !snapshot ? (
          <View style={styles.errorBanner}>
            <View style={styles.errorTopRow}>
              <ShieldAlert size={16} color="#111827" strokeWidth={1.9} />
              <Text style={styles.errorTitle}>Couldn&apos;t refresh settings</Text>
            </View>
            <Text style={styles.errorDesc}>{loadError}</Text>
            <Pressable
              onPress={() => void loadSnapshot(false)}
              style={styles.retryBtn}
            >
              <RefreshCw size={13} color="#0B0F19" strokeWidth={2} />
              <Text style={styles.retryBtnText}>Try again</Text>
            </Pressable>
          </View>
        ) : null}

        {/* Flat Profile Header Row */}
        <Pressable
          onPress={() => setProfileSheetOpen(true)}
          onPressIn={() => setProfilePressed(true)}
          onPressOut={() => setProfilePressed(false)}
          accessibilityRole="button"
          accessibilityLabel="View or edit profile"
        >
          <View
            style={[
              styles.profileRow,
              profilePressed && styles.profileRowPressed,
            ]}
          >
            {showAvatarImage && profile.profilePhotoUrl ? (
              <Image
                source={{ uri: profile.profilePhotoUrl }}
                style={styles.avatarImage}
                onError={() => setFailedAvatarUrl(profile.profilePhotoUrl)}
              />
            ) : (
              <View style={styles.avatarCircle}>
                <Text style={styles.avatarInitials}>
                  {getInitials(profile.fullName)}
                </Text>
              </View>
            )}

            <View style={styles.profileInfo}>
              <Text numberOfLines={1} style={styles.profileName}>
                {profile.fullName}
              </Text>
              <Text numberOfLines={1} style={styles.profileContact}>
                {profile.email ?? profile.phoneNumber}
              </Text>
              <Text numberOfLines={1} style={styles.profileMeta}>
                {accountMeta}
              </Text>
            </View>

            <ChevronRight size={18} color="#C4C7CC" strokeWidth={1.9} />
          </View>
        </Pressable>

        {/* Identity & Verification */}
        <SectionLabel title="Identity & verification" />
        <SettingsGroup>
          <SettingsRow
            icon={<ShieldCheck size={18} color="#111827" strokeWidth={1.8} />}
            title="Identity verification (NIN)"
            subtitle={
              profile.kycTier === 2
                ? "Verified legal name locked for payout & delivery safety"
                : "Upgrade to Tier 2 for higher limits and PoD access"
            }
            badge={
              <StatusPill
                label={profile.kycTier === 2 ? "Verified" : "Upgrade"}
                tone={profile.kycTier === 2 ? "neutral" : "amber"}
              />
            }
            onPress={() => {
              if (profile.kycTier === 2) {
                setProfileSheetOpen(true);
              } else {
                router.push("/(auth)/verify-nin");
              }
            }}
          />

          {profile.cacNumber ? (
            <>
              <SettingsDivider />
              <SettingsRow
                icon={<Building2 size={18} color="#5E5E5E" strokeWidth={1.8} />}
                title="CAC registration"
                value={profile.cacNumber}
                showChevron={false}
              />
            </>
          ) : null}

          <SettingsDivider />
          <SettingsRow
            icon={<FileText size={18} color="#5E5E5E" strokeWidth={1.8} />}
            title={
              profile.nameLocked
                ? "Request legal name or KYC update"
                : "Request account detail correction"
            }
            subtitle="Reviewed directly by Senddly Ops"
            onPress={() =>
              openChangeRequest(
                profile.nameLocked ? "LEGAL_NAME_CHANGE" : "KYC_CORRECTION"
              )
            }
          />
        </SettingsGroup>

        {/* Open Change Requests */}
        {openRequests.length > 0 ? (
          <>
            <SectionLabel
              title="Open requests"
              rightText={`${openRequests.length}`}
            />
            <SettingsGroup>
              {openRequests.map((req, idx) => (
                <View key={req.id}>
                  {idx > 0 ? <SettingsDivider /> : null}
                  <SettingsRow
                    icon={<Clock size={18} color="#5E5E5E" strokeWidth={1.8} />}
                    title={formatChangeRequestLabel(req.requestType)}
                    subtitle={`${req.reason} · ${formatShortDate(req.createdAt)}`}
                    badge={
                      <StatusPill
                        label={formatStatusLabel(req.status)}
                        tone={getRequestTone(req.status)}
                      />
                    }
                    showChevron={false}
                  />
                </View>
              ))}
            </SettingsGroup>
          </>
        ) : null}

        {/* Payments & Payout Bank */}
        <SectionLabel title="Payments & payout bank" />
        <SettingsGroup>
          {walletAvailable !== null ? (
            <>
              <SettingsRow
                icon={<Wallet size={18} color="#111827" strokeWidth={1.8} />}
                title="Wallet balance"
                subtitle={
                  walletFrozen
                    ? "Wallet is frozen — contact Senddly Support"
                    : walletEscrow > 0
                      ? `${formatNairaExact(walletEscrow)} held in escrow`
                      : "Refunds and PoD settlements credit here"
                }
                value={formatNairaExact(walletAvailable)}
                badge={
                  walletFrozen ? (
                    <StatusPill label="Frozen" tone="red" />
                  ) : undefined
                }
                showChevron={false}
              />
              <SettingsDivider />
            </>
          ) : null}

          <SettingsRow
            icon={<Landmark size={18} color="#111827" strokeWidth={1.8} />}
            title={
              bankAccount
                ? `${bankAccount.bankName ?? "Bank"} · •••• ${bankAccount.accountLast4}`
                : "Add payout bank"
            }
            subtitle={
              bankAccount
                ? bankAccount.accountName ?? "Verified Nigerian bank account"
                : "For PoD item settlements and wallet refunds"
            }
            badge={
              bankAccount ? (
                <StatusPill
                  label={
                    bankAccount.nameMatch === "MATCHED" ? "Matched" : "Review"
                  }
                  tone={
                    bankAccount.nameMatch === "MATCHED" ? "neutral" : "amber"
                  }
                />
              ) : undefined
            }
            onPress={() => setBankModalOpen(true)}
          />

          {bankAccount ? (
            <>
              <SettingsDivider />
              <SettingsRow
                icon={<Trash2 size={18} color="#C62828" strokeWidth={1.8} />}
                title="Remove saved bank"
                danger
                loading={removingBank}
                onPress={() => void handleRemoveBank()}
              />
            </>
          ) : null}

          <SettingsDivider />
          <SettingsRow
            icon={<CreditCard size={18} color="#5E5E5E" strokeWidth={1.8} />}
            title="Delivery checkout"
            subtitle="Pay per delivery via Paystack card or bank transfer"
            showChevron={false}
          />
        </SettingsGroup>

        {/* Default Vehicle */}
        {prefs ? (
          <>
            <SectionLabel title="Default vehicle" />
            <View style={styles.segmentedWrap}>
              <View style={styles.segmentedTrack}>
                {VEHICLE_CHOICES.map((opt) => {
                  const active = prefs.defaultVehicleClass === opt.key;
                  return (
                    <Pressable
                      key={opt.key}
                      onPress={() => {
                        if (!active) {
                          void handlePrefPatch({ defaultVehicleClass: opt.key });
                        }
                      }}
                      style={[
                        styles.segmentedItem,
                        active && styles.segmentedItemActive,
                      ]}
                    >
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.segmentedLabel,
                          active && styles.segmentedLabelActive,
                        ]}
                      >
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <Text style={styles.segmentedHint}>
                Pre-selected when you start a new delivery request.
              </Text>
            </View>
          </>
        ) : null}

        {/* Notifications */}
        {prefs ? (
          <>
            <SectionLabel
              title="Notifications"
              rightText={prefs.pushEnabled ? "On" : "Paused"}
            />
            <SettingsGroup>
              <SettingsToggleRow
                icon={<Bell size={18} color="#111827" strokeWidth={1.8} />}
                title="Push notifications"
                subtitle="Real-time delivery alerts"
                value={prefs.pushEnabled}
                onValueChange={(next) =>
                  void handlePrefPatch({ pushEnabled: next })
                }
              />
              <SettingsDivider />
              <SettingsToggleRow
                icon={<Truck size={18} color="#5E5E5E" strokeWidth={1.8} />}
                title="Order updates"
                value={prefs.notifyOrderUpdates}
                disabled={!prefs.pushEnabled}
                onValueChange={(next) =>
                  void handlePrefPatch({ notifyOrderUpdates: next })
                }
              />
              <SettingsDivider />
              <SettingsToggleRow
                icon={<Clock size={18} color="#5E5E5E" strokeWidth={1.8} />}
                title="Rider bids & offers"
                value={prefs.notifyBiddingOffers}
                disabled={!prefs.pushEnabled}
                onValueChange={(next) =>
                  void handlePrefPatch({ notifyBiddingOffers: next })
                }
              />
              <SettingsDivider />
              <SettingsToggleRow
                icon={<CreditCard size={18} color="#5E5E5E" strokeWidth={1.8} />}
                title="Payments & settlements"
                value={prefs.notifyPayments}
                disabled={!prefs.pushEnabled}
                onValueChange={(next) =>
                  void handlePrefPatch({ notifyPayments: next })
                }
              />
              <SettingsDivider />
              <SettingsToggleRow
                icon={
                  <MessageCircle size={18} color="#5E5E5E" strokeWidth={1.8} />
                }
                title="Offers & product news"
                value={prefs.notifyMarketing}
                onValueChange={(next) =>
                  void handlePrefPatch({ notifyMarketing: next })
                }
              />
            </SettingsGroup>
          </>
        ) : null}

        {/* Support & Legal */}
        <SectionLabel title="Support & legal" />
        <SettingsGroup>
          <SettingsRow
            icon={
              <MessageCircle size={18} color="#111827" strokeWidth={1.8} />
            }
            title="WhatsApp support"
            subtitle="24/7 response for live delivery issues"
            onPress={() =>
              void openExternalUrl(
                buildWhatsAppUrl(buildSupportMessage({ user: useAuthStore.getState().user, category: "delivery" })),
                () =>
                  toast.info(
                    "WhatsApp unavailable",
                    `Message us at ${SUPPORT_CONFIG.displayPhone} (24/7).`
                  )
              )
            }
          />
          <SettingsDivider />
          <SettingsRow
            icon={<Mail size={18} color="#5E5E5E" strokeWidth={1.8} />}
            title="Email support"
            value={SUPPORT_CONFIG.email}
            onPress={() =>
              void openExternalUrl(
                buildSupportMailtoUrl({ user: useAuthStore.getState().user, category: "other" }),
                () => toast.info("Email support", SUPPORT_CONFIG.email)
              )
            }
          />
          <SettingsDivider />
          <SettingsRow
            icon={<Phone size={18} color="#5E5E5E" strokeWidth={1.8} />}
            title="Call support"
            value={SUPPORT_CONFIG.displayPhone}
            onPress={() =>
              void openExternalUrl(`tel:${SUPPORT_CONFIG.phone}`, () =>
                toast.info("Call support", SUPPORT_CONFIG.displayPhone)
              )
            }
          />
          <SettingsDivider />
          <SettingsRow
            icon={<LifeBuoy size={18} color="#5E5E5E" strokeWidth={1.8} />}
            title="Help center"
            subtitle="FAQs, issue helper & 24/7 contact"
            onPress={() => router.push("/support" as Href)}
          />
          <SettingsDivider />
          <SettingsRow
            icon={<ExternalLink size={17} color="#5E5E5E" strokeWidth={1.8} />}
            title="Terms of Service"
            onPress={() =>
              void openExternalUrl(SUPPORT_CONFIG.termsUrl, () =>
                toast.info("Terms of Service", SUPPORT_CONFIG.termsUrl)
              )
            }
          />
          <SettingsDivider />
          <SettingsRow
            icon={<ExternalLink size={17} color="#5E5E5E" strokeWidth={1.8} />}
            title="Privacy Policy"
            onPress={() =>
              void openExternalUrl(SUPPORT_CONFIG.privacyUrl, () =>
                toast.info("Privacy Policy", SUPPORT_CONFIG.privacyUrl)
              )
            }
          />
          <SettingsDivider />
          <SettingsRow
            icon={<ExternalLink size={17} color="#5E5E5E" strokeWidth={1.8} />}
            title="Refund Policy"
            onPress={() =>
              void openExternalUrl(SUPPORT_CONFIG.refundUrl, () =>
                toast.info("Refund Policy", SUPPORT_CONFIG.refundUrl)
              )
            }
          />
        </SettingsGroup>

        {/* Session & Privacy */}
        <SectionLabel title="Session & privacy" />
        <SettingsGroup>
          <SettingsRow
            icon={<LogOut size={18} color="#111827" strokeWidth={1.8} />}
            title="Sign out"
            onPress={() => void handleSignOut()}
          />
          <SettingsDivider />
          <SettingsRow
            icon={<Trash2 size={18} color="#C62828" strokeWidth={1.8} />}
            title="Delete account"
            danger
            onPress={() => setDeleteSheetOpen(true)}
          />
        </SettingsGroup>

        <View style={styles.footerBand}>
          <Text style={[styles.versionFooter, primitiveStyles.tabular]}>
            Senddly · v{appVersion}
          </Text>
        </View>
      </ScrollView>

      <ProfileEditorSheet
        visible={profileSheetOpen}
        profile={profile}
        onClose={() => setProfileSheetOpen(false)}
        onSaved={handleProfileSaved}
        onRequestNameChange={() => openChangeRequest("LEGAL_NAME_CHANGE")}
      />

      <BankAccountModal
        visible={bankModalOpen}
        existingAccount={bankAccount}
        isRider={false}
        isKycVerified={profile.kycTier === 2}
        onClose={() => setBankModalOpen(false)}
        onSaved={(saved) => {
          setSnapshot((prev) =>
            prev ? { ...prev, bankAccount: saved } : prev
          );
          void loadSnapshot(true);
        }}
      />

      <ChangeRequestSheet
        visible={changeRequestOpen}
        initialType={changeRequestType}
        allowedTypes={allowedChangeTypes}
        onClose={() => setChangeRequestOpen(false)}
        onSubmitted={handleRequestSubmitted}
      />

      <DeleteAccountSheet
        visible={deleteSheetOpen}
        initialEligibility={
          snapshot?.deletionEligibility ?? DEFAULT_ELIGIBILITY
        }
        retainedDataNotice={
          snapshot?.retainedDataNotice ?? DEFAULT_RETAINED_NOTICE
        }
        onClose={() => setDeleteSheetOpen(false)}
        onDeleted={handleAccountDeleted}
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
    backgroundColor: "#FFFFFF",
  },
  pageHeader: {
    paddingHorizontal: 20,
    paddingTop: 14,
    paddingBottom: 6,
    backgroundColor: "#FFFFFF",
  },
  pageTitle: {
    fontSize: 32,
    fontWeight: "700",
    letterSpacing: -0.8,
    color: "#0B0F19",
  },
  errorBanner: {
    marginHorizontal: 20,
    marginTop: 8,
    marginBottom: 12,
    padding: 14,
    borderRadius: 10,
    backgroundColor: "#F4F4F5",
  },
  errorTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  errorTitle: {
    fontSize: 13.5,
    fontWeight: "600",
    color: "#0B0F19",
  },
  errorDesc: {
    fontSize: 12.5,
    lineHeight: 18,
    color: "#52525B",
    marginTop: 4,
  },
  retryBtn: {
    marginTop: 10,
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#D4D4D8",
    backgroundColor: "#FFFFFF",
  },
  retryBtnText: {
    fontSize: 12.5,
    fontWeight: "600",
    color: "#0B0F19",
  },
  profileRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 20,
    paddingVertical: 18,
    backgroundColor: "#FFFFFF",
  },
  profileRowPressed: {
    backgroundColor: "#F5F5F5",
  },
  avatarCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: "#0B0F19",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarImage: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: "#E4E4E7",
  },
  avatarInitials: {
    fontSize: 18,
    fontWeight: "700",
    color: "#FFFFFF",
    letterSpacing: -0.3,
  },
  profileInfo: {
    flex: 1,
    minWidth: 0,
  },
  profileName: {
    fontSize: 18,
    fontWeight: "700",
    color: "#0B0F19",
    letterSpacing: -0.3,
  },
  profileContact: {
    fontSize: 13.5,
    color: "#5E5E5E",
    marginTop: 2,
  },
  profileMeta: {
    fontSize: 12,
    fontWeight: "500",
    color: "#8E8E93",
    marginTop: 3,
  },
  segmentedWrap: {
    paddingHorizontal: 20,
    paddingTop: 6,
    paddingBottom: 18,
    backgroundColor: "#FFFFFF",
  },
  segmentedTrack: {
    flexDirection: "row",
    padding: 3,
    borderRadius: 10,
    backgroundColor: "#F2F2F3",
  },
  segmentedItem: {
    flex: 1,
    paddingVertical: 9,
    paddingHorizontal: 6,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  segmentedItemActive: {
    backgroundColor: "#FFFFFF",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#DCDCE0",
  },
  segmentedLabel: {
    fontSize: 13,
    fontWeight: "500",
    color: "#6B6B6B",
  },
  segmentedLabelActive: {
    fontWeight: "600",
    color: "#0B0F19",
  },
  segmentedHint: {
    fontSize: 12,
    color: "#8E8E93",
    marginTop: 8,
  },
  footerBand: {
    backgroundColor: "#F4F4F5",
    paddingTop: 20,
    paddingBottom: 34,
    alignItems: "center",
  },
  versionFooter: {
    fontSize: 12,
    fontWeight: "500",
    color: "#8E8E93",
  },
});