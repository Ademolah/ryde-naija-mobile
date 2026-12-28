import { buildSupportMailtoUrl, buildSupportMessage, buildWhatsAppUrl } from "@/lib/support";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  Image,
  Linking,
  Platform,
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
import * as ImagePicker from "expo-image-picker";
import * as Location from "expo-location";
import * as Notifications from "expo-notifications";
import {
  Bell,
  Camera,
  Check,
  ChevronRight,
  Clock,
  ExternalLink,
  FileText,
  Landmark,
  LifeBuoy,
  LogOut,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Star,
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
import { formatCourierVehicleSummary } from "@/lib/auth-routing";
import { confirmAction, toast } from "@/lib/feedback";
import {
  fetchSettingsSnapshot,
  removeSavedBankAccount,
  updateSettingsPreferences,
  type ChangeRequestType,
  type DeletionEligibility,
  type NavAppPreference,
  type OpenChangeRequest,
  type SettingsProfile,
  type SettingsSnapshot,
  type UserPreferences,
} from "@/lib/settings-api";
import { useAuthStore, type VehicleFuelType } from "@/store/auth.store";

type PrefPatch = Partial<Omit<UserPreferences, "updatedAt">>;

type PermLevel =
  | "always"
  | "while_using"
  | "granted"
  | "prompt"
  | "blocked"
  | "unavailable";

interface PermStatus {
  level: PermLevel;
  canAskAgain: boolean;
}

interface DevicePermissions {
  location: PermStatus;
  camera: PermStatus;
  notifications: PermStatus;
}

const DEFAULT_PERMS: DevicePermissions = {
  location: { level: "prompt", canAskAgain: true },
  camera: { level: "prompt", canAskAgain: true },
  notifications: { level: "prompt", canAskAgain: true },
};

const NAV_APP_OPTIONS: Array<{
  key: NavAppPreference;
  label: string;
  iosOnly?: boolean;
}> = [
  { key: "GOOGLE_MAPS", label: "Google Maps" },
  { key: "WAZE", label: "Waze" },
  { key: "APPLE_MAPS", label: "Apple Maps", iosOnly: true },
];

const RIDER_CHANGE_TYPES: ChangeRequestType[] = [
  "VEHICLE_CHANGE",
  "OPERATING_CITY_CHANGE",
  "LEGAL_NAME_CHANGE",
  "KYC_CORRECTION",
  "OTHER",
];

const DEFAULT_ELIGIBILITY: DeletionEligibility = {
  canDelete: true,
  blockers: [],
};

const VALID_FUEL_TYPES = new Set<VehicleFuelType>(["PMS", "CNG", "EV", "PEDAL"]);

const DEFAULT_RETAINED_NOTICE =
  "Your profile credentials and preferences will be permanently removed. Financial ledger records, completed trip logs, and compliance audit entries may be retained as required by Nigerian financial regulations.";

function toFuelType(value: string | null | undefined): VehicleFuelType | undefined {
  if (!value) return undefined;
  const upper = value.toUpperCase() as VehicleFuelType;
  return VALID_FUEL_TYPES.has(upper) ? upper : undefined;
}

function formatFuelType(fuel: string | null | undefined): string {
  if (!fuel) return "—";
  const upper = fuel.toUpperCase();
  if (upper === "CNG") return "CNG";
  if (upper === "LPG") return "LPG";
  if (upper === "EV") return "Electric";
  if (upper === "PMS") return "Petrol";
  if (upper === "PEDAL") return "Pedal";
  return upper.charAt(0) + upper.slice(1).toLowerCase();
}

function formatOnTimeRate(
  rate: number,
  lifetimeDeliveries: number
): string {
  if (!Number.isFinite(rate) || lifetimeDeliveries <= 0) return "—";
  const normalized = rate > 0 && rate <= 1 ? rate * 100 : rate;
  const clamped = Math.max(0, Math.min(100, Math.round(normalized)));
  return `${clamped}%`;
}

function getExpiryMeta(iso: string | null | undefined): {
  dateLabel: string;
  label: string;
  tone: "neutral" | "amber" | "red";
} | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  const daysLeft = Math.ceil((ms - Date.now()) / 86_400_000);
  const dateLabel = formatShortDate(iso);

  if (daysLeft < 0) {
    return { dateLabel, label: "Expired", tone: "red" };
  }
  if (daysLeft <= 30) {
    return {
      dateLabel,
      label: daysLeft === 0 ? "Due today" : `${daysLeft}d left`,
      tone: "amber",
    };
  }
  return { dateLabel, label: "Valid", tone: "neutral" };
}

function getKycLabel(status: string): string {
  const upper = status.toUpperCase();
  if (upper === "APPROVED") return "Approved";
  if (upper === "REJECTED") return "Action needed";
  return "In review";
}

function getRequestTone(status: string): "neutral" | "amber" | "red" {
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

function getPermMeta(status: PermStatus): {
  label: string;
  tone: "neutral" | "amber" | "red";
} {
  switch (status.level) {
    case "always":
      return { label: "Always", tone: "neutral" };
    case "granted":
      return { label: "Allowed", tone: "neutral" };
    case "while_using":
      return { label: "While using", tone: "amber" };
    case "blocked":
      return { label: "Blocked", tone: "red" };
    case "unavailable":
      return { label: "N/A", tone: "neutral" };
    default:
      return { label: "Enable", tone: "amber" };
  }
}

export default function RiderSettingsScreen() {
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
  const [perms, setPerms] = useState<DevicePermissions>(DEFAULT_PERMS);
  const [profilePressed, setProfilePressed] = useState(false);

  const [profileSheetOpen, setProfileSheetOpen] = useState(false);
  const [bankModalOpen, setBankModalOpen] = useState(false);
  const [changeRequestOpen, setChangeRequestOpen] = useState(false);
  const [changeRequestType, setChangeRequestType] =
    useState<ChangeRequestType>("VEHICLE_CHANGE");
  const [deleteSheetOpen, setDeleteSheetOpen] = useState(false);

  const hasLoadedRef = useRef(false);
  const prefsRef = useRef<UserPreferences | null>(null);
  const prefSeqRef = useRef(0);

  const checkPermissions = useCallback(async () => {
    if (Platform.OS === "web") {
      setPerms({
        location: { level: "unavailable", canAskAgain: false },
        camera: { level: "unavailable", canAskAgain: false },
        notifications: { level: "unavailable", canAskAgain: false },
      });
      return;
    }

    const next: DevicePermissions = {
      location: { level: "unavailable", canAskAgain: false },
      camera: { level: "unavailable", canAskAgain: false },
      notifications: { level: "unavailable", canAskAgain: false },
    };

    try {
      const fg = await Location.getForegroundPermissionsAsync();
      if (fg.status === "granted") {
        let bgGranted = false;
        try {
          const bg = await Location.getBackgroundPermissionsAsync();
          bgGranted = bg.status === "granted";
        } catch {
          bgGranted = false;
        }
        next.location = {
          level: bgGranted ? "always" : "while_using",
          canAskAgain: true,
        };
      } else if (fg.status === "denied" && !fg.canAskAgain) {
        next.location = { level: "blocked", canAskAgain: false };
      } else {
        next.location = { level: "prompt", canAskAgain: fg.canAskAgain };
      }
    } catch {
      next.location = { level: "unavailable", canAskAgain: false };
    }

    try {
      const cam = await ImagePicker.getCameraPermissionsAsync();
      if (cam.granted || cam.status === "granted") {
        next.camera = { level: "granted", canAskAgain: true };
      } else if (cam.status === "denied" && !cam.canAskAgain) {
        next.camera = { level: "blocked", canAskAgain: false };
      } else {
        next.camera = { level: "prompt", canAskAgain: cam.canAskAgain };
      }
    } catch {
      next.camera = { level: "unavailable", canAskAgain: false };
    }

    try {
      const notif = await Notifications.getPermissionsAsync();
      if (notif.granted || notif.status === "granted") {
        next.notifications = { level: "granted", canAskAgain: true };
      } else if (notif.status === "denied" && !notif.canAskAgain) {
        next.notifications = { level: "blocked", canAskAgain: false };
      } else {
        next.notifications = { level: "prompt", canAskAgain: notif.canAskAgain };
      }
    } catch {
      next.notifications = { level: "unavailable", canAskAgain: false };
    }

    setPerms(next);
  }, []);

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
          rider_kyc_status: data.rider?.kycStatus,
          vehicle_id: data.rider?.vehicle?.id,
          vehicle_class: data.rider?.vehicle?.vehicleClass,
          bike_type: data.rider?.vehicle?.bikeType ?? null,
          vehicle_fuel_type: toFuelType(data.rider?.vehicle?.fuelType),
          plate_number: data.rider?.vehicle?.plateNumber ?? null,
          fleet_tag: data.rider?.vehicle?.fleetTag ?? null,
          vehicle_make_model: data.rider?.vehicle?.makeModel,
        });
      } catch (err) {
        const msg = extractApiError(
          err,
          "Could not load your courier settings right now."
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
      void checkPermissions();
    }, [loadSnapshot, checkPermissions])
  );

  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        void checkPermissions();
      }
    });
    return () => sub.remove();
  }, [checkPermissions]);

  const handleRefresh = useCallback(() => {
    setRefreshing(true);
    void Promise.all([loadSnapshot(true), checkPermissions()]);
  }, [loadSnapshot, checkPermissions]);

  const fallbackProfile: SettingsProfile = useMemo(() => {
    const fullName = authUser?.full_name ?? "Senddly Courier";
    const parts = fullName.trim().split(/\s+/).filter(Boolean);
    const kycTier = authUser?.kyc_tier === 2 ? 2 : 1;
    return {
      id: authUser?.id ?? "",
      firstName: authUser?.first_name ?? parts[0] ?? "",
      lastName: authUser?.last_name ?? parts.slice(1).join(" ") ?? "",
      fullName,
      phoneNumber: authUser?.phone_number ?? "",
      email: authUser?.email ?? null,
      role: authUser?.role ?? "RIDER",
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
  const rider = snapshot?.rider ?? null;
  const vehicle = rider?.vehicle ?? null;
  const isBicycle =
    vehicle?.vehicleClass === "BIKE" && vehicle?.bikeType === "BICYCLE";
  const bankAccount = snapshot?.bankAccount ?? null;
  const openRequests = snapshot?.openChangeRequests ?? [];
  const kycLabel = getKycLabel(
    rider?.kycStatus ?? authUser?.rider_kyc_status ?? "PENDING"
  );

  const walletAvailable =
    snapshot?.wallet?.availableBalance ??
    (authWallet ? Number(authWallet.available_balance) || 0 : null);
  const walletEscrow =
    snapshot?.wallet?.escrowBalance ??
    (authWallet ? Number(authWallet.escrow_balance) || 0 : 0);
  const walletFrozen =
    snapshot?.wallet?.isFrozen ?? Boolean(authWallet?.is_frozen);

  const roadworthinessMeta = getExpiryMeta(vehicle?.roadworthinessExpiry);
  const insuranceMeta = getExpiryMeta(vehicle?.insuranceExpiry);

  const showAvatarImage =
    Boolean(profile.profilePhotoUrl) &&
    failedAvatarUrl !== profile.profilePhotoUrl;

  const openChangeRequest = (type: ChangeRequestType) => {
    setChangeRequestType(type);
    setChangeRequestOpen(true);
  };

  const openAppSettings = useCallback(async () => {
    try {
      await Linking.openSettings();
    } catch {
      toast.info(
        "Settings unavailable",
        "Open your phone Settings app to manage Senddly permissions."
      );
    }
  }, []);

  const handleLocationPermission = async () => {
    if (perms.location.level === "unavailable") return;
    if (
      perms.location.level === "blocked" ||
      perms.location.level === "while_using" ||
      perms.location.level === "always"
    ) {
      await openAppSettings();
      return;
    }
    try {
      await Location.requestForegroundPermissionsAsync();
    } catch {
      await openAppSettings();
    } finally {
      await checkPermissions();
    }
  };

  const handleCameraPermission = async () => {
    if (perms.camera.level === "unavailable") return;
    if (perms.camera.level === "blocked" || perms.camera.level === "granted") {
      await openAppSettings();
      return;
    }
    try {
      await ImagePicker.requestCameraPermissionsAsync();
    } catch {
      await openAppSettings();
    } finally {
      await checkPermissions();
    }
  };

  const handleNotificationPermission = async () => {
    if (perms.notifications.level === "unavailable") return;
    if (
      perms.notifications.level === "blocked" ||
      perms.notifications.level === "granted"
    ) {
      await openAppSettings();
      return;
    }
    try {
      await Notifications.requestPermissionsAsync();
    } catch {
      await openAppSettings();
    } finally {
      await checkPermissions();
    }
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
        const reverted: UserPreferences = {
          ...(prefsRef.current ?? previous),
          ...rollback,
        };
        prefsRef.current = reverted;
        setPreferences(reverted);
        setSnapshot((prev) =>
          prev ? { ...prev, preferences: reverted } : prev
        );
        toast.error(
          "Could not save preference",
          extractApiError(err, "Please try again in a moment.")
        );
      }
    },
    [setPreferences]
  );

  const handleTogglePush = (next: boolean) => {
    void handlePrefPatch({ pushEnabled: next });
    if (next && Platform.OS !== "web") {
      if (perms.notifications.level === "blocked") {
        toast.info(
          "Enable in device settings",
          "Allow Senddly notifications in system settings to get live job alerts."
        );
      } else if (
        perms.notifications.level === "prompt" &&
        perms.notifications.canAskAgain
      ) {
        void Notifications.requestPermissionsAsync()
          .catch(() => undefined)
          .finally(() => void checkPermissions());
      }
    }
  };

  const handleRemoveBank = async () => {
    if (!bankAccount || removingBank) return;
    const result = await confirmAction({
      title: "Remove saved bank?",
      message: `${bankAccount.bankName ?? "This bank"} •••• ${bankAccount.accountLast4} will be unlinked. You'll need to add a bank again before withdrawing earnings.`,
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
        "Add a verified Nigerian bank account anytime to withdraw."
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
      message: rider?.isOnline
        ? "You will go offline and stop receiving nearby delivery requests."
        : "You can sign back in anytime to view available jobs.",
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
  const locMeta = getPermMeta(perms.location);
  const camMeta = getPermMeta(perms.camera);
  const notifMeta = getPermMeta(perms.notifications);

  const accountMeta = [
    formatRoleLabel(profile.role),
    kycLabel,
    rider?.isPro ? "PRO" : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const complianceItems = rider
    ? isBicycle
      ? [
          { label: "Cycle Tag issued", ok: Boolean(vehicle?.fleetTag) },
          { label: "LASSRA ID (optional)", ok: rider.documents.hasLassra },
        ]
      : [
          { label: "Driver's license", ok: rider.documents.hasLicense },
          { label: "LASDRI card", ok: rider.documents.hasLasdri },
          { label: "LASSRA ID", ok: rider.documents.hasLassra },
          { label: "Goods-in-Transit", ok: rider.goodsInTransitVerified },
        ]
    : [];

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
          accessibilityLabel="View or edit courier profile"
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
                  {getInitials(profile.fullName, "C")}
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

        {/* Courier Stats Bar */}
        {rider ? (
          <View style={styles.statsBar}>
            <View style={styles.statCell}>
              <View style={styles.statValRow}>
                <Star
                  size={12}
                  color="#0B0F19"
                  fill="#0B0F19"
                  strokeWidth={1.6}
                />
                <Text style={[styles.statVal, primitiveStyles.tabular]}>
                  {Number(rider.rating || 0).toFixed(1)}
                </Text>
              </View>
              <Text style={styles.statLabel}>Rating</Text>
            </View>

            <View style={styles.statHairline} />

            <View style={styles.statCell}>
              <Text style={[styles.statVal, primitiveStyles.tabular]}>
                {rider.lifetimeDeliveries.toLocaleString("en-NG")}
              </Text>
              <Text style={styles.statLabel}>Trips</Text>
            </View>

            <View style={styles.statHairline} />

            <View style={styles.statCell}>
              <Text style={[styles.statVal, primitiveStyles.tabular]}>
                {formatOnTimeRate(rider.onTimeRate, rider.lifetimeDeliveries)}
              </Text>
              <Text style={styles.statLabel}>On-time</Text>
            </View>
          </View>
        ) : null}

        {/* Identity & Vehicle */}
        <SectionLabel title="Identity & vehicle" />
        <SettingsGroup>
          <SettingsRow
            icon={<ShieldCheck size={18} color="#111827" strokeWidth={1.8} />}
            title="Identity (NIN)"
            subtitle={
              profile.kycTier === 2
                ? "Legal name locked for payout safety"
                : "Complete NIN verification to go online"
            }
            badge={
              <StatusPill
                label={profile.kycTier === 2 ? "Verified" : "Required"}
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

          <SettingsDivider />

          {vehicle ? (
            <>
              <SettingsRow
                icon={<Truck size={18} color="#111827" strokeWidth={1.8} />}
                title={formatCourierVehicleSummary({
                  vehicleClass: vehicle.vehicleClass,
                  bikeType: vehicle.bikeType,
                  plateNumber: vehicle.plateNumber,
                  fleetTag: vehicle.fleetTag,
                })}
                subtitle={`${vehicle.makeModel} · ${formatFuelType(vehicle.fuelType)} · ${vehicle.boxCapacityLiters}L ${isBicycle ? "bag" : "box"}`}
                badge={
                  <StatusPill
                    label={vehicle.isBoxInspected ? "Inspected" : "Pending"}
                    tone={vehicle.isBoxInspected ? "neutral" : "amber"}
                  />
                }
                showChevron={false}
              />

              {roadworthinessMeta ? (
                <>
                  <SettingsDivider />
                  <SettingsRow
                    icon={
                      <FileText size={18} color="#5E5E5E" strokeWidth={1.8} />
                    }
                    title="Roadworthiness"
                    subtitle={`Expires ${roadworthinessMeta.dateLabel}`}
                    badge={
                      <StatusPill
                        label={roadworthinessMeta.label}
                        tone={roadworthinessMeta.tone}
                      />
                    }
                    showChevron={false}
                  />
                </>
              ) : null}

              {insuranceMeta ? (
                <>
                  <SettingsDivider />
                  <SettingsRow
                    icon={
                      <ShieldCheck
                        size={18}
                        color="#5E5E5E"
                        strokeWidth={1.8}
                      />
                    }
                    title="Vehicle insurance"
                    subtitle={`Expires ${insuranceMeta.dateLabel}`}
                    badge={
                      <StatusPill
                        label={insuranceMeta.label}
                        tone={insuranceMeta.tone}
                      />
                    }
                    showChevron={false}
                  />
                </>
              ) : null}
            </>
          ) : (
            <SettingsRow
              icon={<Truck size={18} color="#111827" strokeWidth={1.8} />}
              title="Complete vehicle onboarding"
              subtitle="Add your motorcycle, bicycle, van, or truck to start receiving jobs"
              badge={<StatusPill label="Setup" tone="amber" />}
              onPress={() => router.push("/(auth)/rider-onboarding")}
            />
          )}

          {complianceItems.length > 0 ? (
            <>
              <SettingsDivider />
              <View style={styles.complianceSection}>
                <Text style={styles.complianceLabel}>
                  {isBicycle ? "Bicycle compliance" : "Compliance documents"}
                </Text>
                <View style={styles.complianceGrid}>
                  {complianceItems.map((doc) => (
                    <View key={doc.label} style={styles.complianceItem}>
                      {doc.ok ? (
                        <Check size={14} color="#0B0F19" strokeWidth={2.2} />
                      ) : (
                        <Clock size={14} color="#8E8E93" strokeWidth={1.8} />
                      )}
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.complianceText,
                          !doc.ok && styles.complianceTextPending,
                        ]}
                      >
                        {doc.label}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            </>
          ) : null}

          <SettingsDivider />
          <SettingsRow
            icon={<FileText size={18} color="#5E5E5E" strokeWidth={1.8} />}
            title="Request record change"
            subtitle="Vehicle, city, or legal name updates via Senddly Ops"
            onPress={() => openChangeRequest("VEHICLE_CHANGE")}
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

        {/* Payouts & Wallet */}
        <SectionLabel title="Payouts & wallet" />
        <SettingsGroup>
          {walletAvailable !== null ? (
            <>
              <SettingsRow
                icon={<Wallet size={18} color="#111827" strokeWidth={1.8} />}
                title="Earnings wallet"
                subtitle={
                  walletFrozen
                    ? "Frozen — contact Senddly Support"
                    : walletEscrow > 0
                      ? `${formatNairaExact(walletEscrow)} in escrow`
                      : "View ledger & withdraw earnings"
                }
                value={formatNairaExact(walletAvailable)}
                badge={
                  walletFrozen ? (
                    <StatusPill label="Frozen" tone="red" />
                  ) : undefined
                }
                onPress={() => router.push("/(rider)/earnings")}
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
                ? bankAccount.nameMatch === "MISMATCH_REVIEW"
                  ? "Name mismatch — update for instant payouts"
                  : bankAccount.accountName ?? "Verified for withdrawals"
                : "Must match your verified NIN legal name"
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
        </SettingsGroup>

        {/* Navigation Preference */}
        {prefs ? (
          <>
            <SectionLabel title="Navigation app" />
            <View style={styles.segmentedWrap}>
              <View style={styles.segmentedTrack}>
                {NAV_APP_OPTIONS.map((opt) => {
                  const active = prefs.preferredNavApp === opt.key;
                  const disabledOnPlatform =
                    Boolean(opt.iosOnly) &&
                    Platform.OS === "android" &&
                    !active;
                  return (
                    <Pressable
                      key={opt.key}
                      disabled={disabledOnPlatform}
                      onPress={() => {
                        if (!active) {
                          void handlePrefPatch({ preferredNavApp: opt.key });
                        }
                      }}
                      style={[
                        styles.segmentedItem,
                        active && styles.segmentedItemActive,
                        disabledOnPlatform && styles.segmentedItemDisabled,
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
                Opens automatically when you tap Navigate on an active trip.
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
                subtitle="Nearby dispatch requests and live trip alerts"
                value={prefs.pushEnabled}
                onValueChange={handleTogglePush}
              />
              <SettingsDivider />
              <SettingsToggleRow
                icon={<Clock size={18} color="#5E5E5E" strokeWidth={1.8} />}
                title="Job & bid alerts"
                value={prefs.notifyBiddingOffers}
                disabled={!prefs.pushEnabled}
                onValueChange={(next) =>
                  void handlePrefPatch({ notifyBiddingOffers: next })
                }
              />
              <SettingsDivider />
              <SettingsToggleRow
                icon={<Truck size={18} color="#5E5E5E" strokeWidth={1.8} />}
                title="Active trip updates"
                value={prefs.notifyOrderUpdates}
                disabled={!prefs.pushEnabled}
                onValueChange={(next) =>
                  void handlePrefPatch({ notifyOrderUpdates: next })
                }
              />
              <SettingsDivider />
              <SettingsToggleRow
                icon={<Wallet size={18} color="#5E5E5E" strokeWidth={1.8} />}
                title="Earnings & payouts"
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
                title="Incentives & news"
                value={prefs.notifyMarketing}
                onValueChange={(next) =>
                  void handlePrefPatch({ notifyMarketing: next })
                }
              />
            </SettingsGroup>
          </>
        ) : null}

        {/* Device Permissions */}
        <SectionLabel title="Device permissions" />
        <SettingsGroup>
          <SettingsRow
            icon={<MapPin size={18} color="#111827" strokeWidth={1.8} />}
            title="Location"
            subtitle={
              perms.location.level === "while_using"
                ? "Tap to allow Always in system settings"
                : "Needed for nearby requests & live GPS"
            }
            badge={<StatusPill label={locMeta.label} tone={locMeta.tone} />}
            disabled={perms.location.level === "unavailable"}
            onPress={() => void handleLocationPermission()}
          />
          <SettingsDivider />
          <SettingsRow
            icon={<Camera size={18} color="#111827" strokeWidth={1.8} />}
            title="Camera"
            subtitle="Proof-of-delivery handover photos"
            badge={<StatusPill label={camMeta.label} tone={camMeta.tone} />}
            disabled={perms.camera.level === "unavailable"}
            onPress={() => void handleCameraPermission()}
          />
          <SettingsDivider />
          <SettingsRow
            icon={<Bell size={18} color="#111827" strokeWidth={1.8} />}
            title="System alerts"
            badge={<StatusPill label={notifMeta.label} tone={notifMeta.tone} />}
            disabled={perms.notifications.level === "unavailable"}
            onPress={() => void handleNotificationPermission()}
          />
          <SettingsDivider />
          <SettingsRow
            icon={<ExternalLink size={17} color="#5E5E5E" strokeWidth={1.8} />}
            title="Open phone settings"
            onPress={() => void openAppSettings()}
          />
        </SettingsGroup>

        {/* Support & Legal */}
        <SectionLabel title="Support & legal" />
        <SettingsGroup>
          <SettingsRow
            icon={
              <MessageCircle size={18} color="#111827" strokeWidth={1.8} />
            }
            title="WhatsApp support"
            subtitle="24/7 response for live trip issues"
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
            Senddly Courier · v{appVersion}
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
        isRider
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
        allowedTypes={RIDER_CHANGE_TYPES}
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
  statsBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 14,
    paddingHorizontal: 20,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#EAEAEA",
    backgroundColor: "#FFFFFF",
  },
  statCell: {
    flex: 1,
    alignItems: "center",
  },
  statValRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  statVal: {
    fontSize: 16,
    fontWeight: "700",
    color: "#0B0F19",
  },
  statLabel: {
    fontSize: 11.5,
    fontWeight: "500",
    color: "#8E8E93",
    marginTop: 2,
  },
  statHairline: {
    width: StyleSheet.hairlineWidth,
    height: 26,
    backgroundColor: "#EAEAEA",
  },
  complianceSection: {
    paddingLeft: 56,
    paddingRight: 20,
    paddingVertical: 14,
    backgroundColor: "#FFFFFF",
  },
  complianceLabel: {
    fontSize: 13,
    fontWeight: "600",
    color: "#0B0F19",
    marginBottom: 10,
  },
  complianceGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    rowGap: 10,
  },
  complianceItem: {
    width: "50%",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingRight: 8,
  },
  complianceText: {
    fontSize: 13,
    fontWeight: "500",
    color: "#0B0F19",
    flexShrink: 1,
  },
  complianceTextPending: {
    color: "#8E8E93",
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
  segmentedItemDisabled: {
    opacity: 0.4,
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