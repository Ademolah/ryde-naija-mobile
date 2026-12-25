import { useState } from "react";
import {
  Image,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import {
  Landmark,
  LogOut,
  MessageCircle,
  Settings,
  ShieldCheck,
  Wallet,
  X,
} from "lucide-react-native";
import { confirmAction, toast } from "@/lib/feedback";
import { useAuthStore } from "@/store/auth.store";
import {
  SUPPORT_CONFIG,
  SettingsDivider,
  SettingsGroup,
  SettingsRow,
  StatusPill,
  formatNairaExact,
  formatRoleLabel,
  getInitials,
  openExternalUrl,
  primitiveStyles,
} from "./SettingsPrimitives";

interface AccountMenuSheetProps {
  visible: boolean;
  onClose: () => void;
  onOpenSettings: () => void;
  onOpenVerifyIdentity?: () => void;
  onOpenBank?: () => void;
  /** Pass to override default sign-out confirmation & redirect logic. */
  onSignOut?: () => void;
  /** Optional subtitle line (e.g. "LOS · Bike (KJA-123AB)" for riders). */
  subtitleExtra?: string;
  /** Override wallet balance shown in quick summary strip. */
  walletAvailable?: number | null;
  statusBadge?: {
    label: string;
    tone: "emerald" | "amber" | "red" | "neutral" | "obsidian";
  };
}

export function AccountMenuSheet({
  visible,
  onClose,
  onOpenSettings,
  onOpenVerifyIdentity,
  onOpenBank,
  onSignOut,
  subtitleExtra,
  walletAvailable,
  statusBadge,
}: AccountMenuSheetProps) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const storeWallet = useAuthStore((s) => s.wallet);
  const signOut = useAuthStore((s) => s.signOut);
  const [failedAvatarUrl, setFailedAvatarUrl] = useState<string | null>(null);

  const fullName = user?.full_name ?? "Senddly User";
  const isTier2 = user?.kyc_tier === 2;
  const displayWallet =
    walletAvailable !== undefined
      ? walletAvailable
      : storeWallet
        ? Number(storeWallet.available_balance) || 0
        : null;

  const showAvatarImage =
    Boolean(user?.profile_photo_url) &&
    failedAvatarUrl !== user?.profile_photo_url;

  const runAfterClose = (fn: () => void) => {
    onClose();
    setTimeout(fn, Platform.OS === "ios" ? 180 : 60);
  };

  const handleDefaultSignOut = () => {
    runAfterClose(() => {
      void (async () => {
        if (onSignOut) {
          onSignOut();
          return;
        }
        const result = await confirmAction({
          title: "Sign out?",
          message: "You can sign back in anytime with your email or phone.",
          confirmLabel: "Sign out",
          cancelLabel: "Stay signed in",
          tone: "danger",
        });
        if (!result.confirmed) return;
        await signOut();
        router.replace("/(auth)/onboarding");
      })();
    });
  };

  const statusText = statusBadge
    ? statusBadge.label
    : isTier2
      ? "Tier 2 · Verified"
      : "Tier 1";

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={primitiveStyles.modalBackdrop}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityLabel="Close account menu"
        />

        <View
          style={[
            primitiveStyles.sheet,
            styles.sheetFullBleed,
            { paddingBottom: Math.max(insets.bottom, 16) + 8 },
          ]}
        >
          <View style={primitiveStyles.handle} />

          {/* Header Identity */}
          <View style={styles.headerRow}>
            {showAvatarImage && user?.profile_photo_url ? (
              <Image
                source={{ uri: user.profile_photo_url }}
                style={styles.avatarImage}
                onError={() =>
                  setFailedAvatarUrl(user.profile_photo_url ?? null)
                }
              />
            ) : (
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>{getInitials(fullName)}</Text>
              </View>
            )}

            <View style={styles.headerMeta}>
              <Text numberOfLines={1} style={styles.userName}>
                {fullName}
              </Text>
              <Text numberOfLines={1} style={styles.userSub}>
                {subtitleExtra ?? user?.email ?? user?.phone_number ?? ""}
              </Text>
              <Text numberOfLines={1} style={styles.metaCaption}>
                {formatRoleLabel(user?.role)} · {statusText}
              </Text>
            </View>

            <Pressable
              onPress={onClose}
              style={primitiveStyles.sheetCloseBtn}
              hitSlop={8}
            >
              <X size={16} color="#0B0F19" strokeWidth={2} />
            </Pressable>
          </View>

          {displayWallet !== null ? (
            <View style={styles.walletStrip}>
              <View style={styles.walletLeft}>
                <Wallet size={16} color="#111827" strokeWidth={1.8} />
                <Text style={styles.walletLabel}>Available wallet</Text>
              </View>
              <Text style={[styles.walletAmount, primitiveStyles.tabular]}>
                {formatNairaExact(displayWallet)}
              </Text>
            </View>
          ) : null}

          <View style={styles.sectionBand} />

          <SettingsGroup>
            <SettingsRow
              icon={<Settings size={18} color="#111827" strokeWidth={1.8} />}
              title="Account & settings"
              subtitle="Profile, preferences, support, and privacy"
              onPress={() => runAfterClose(onOpenSettings)}
            />

            {onOpenVerifyIdentity ? (
              <>
                <SettingsDivider />
                <SettingsRow
                  icon={
                    <ShieldCheck size={18} color="#111827" strokeWidth={1.8} />
                  }
                  title="Identity verification (NIN)"
                  badge={
                    <StatusPill
                      label={isTier2 ? "Verified" : "Upgrade"}
                      tone={isTier2 ? "neutral" : "amber"}
                    />
                  }
                  onPress={() => runAfterClose(onOpenVerifyIdentity)}
                />
              </>
            ) : null}

            {onOpenBank ? (
              <>
                <SettingsDivider />
                <SettingsRow
                  icon={<Landmark size={18} color="#111827" strokeWidth={1.8} />}
                  title="Payout bank account"
                  subtitle="Manage Nigerian bank details"
                  onPress={() => runAfterClose(onOpenBank)}
                />
              </>
            ) : null}

            <SettingsDivider />
            <SettingsRow
              icon={
                <MessageCircle size={18} color="#111827" strokeWidth={1.8} />
              }
              title="WhatsApp support"
              onPress={() =>
                runAfterClose(() => {
                  void openExternalUrl(
                    `https://wa.me/${SUPPORT_CONFIG.whatsapp}`,
                    () =>
                      toast.info(
                        "WhatsApp unavailable",
                        `Message us at ${SUPPORT_CONFIG.phone}.`
                      )
                  );
                })
              }
            />
          </SettingsGroup>

          <View style={styles.sectionBand} />

          <SettingsGroup>
            <SettingsRow
              icon={<LogOut size={18} color="#111827" strokeWidth={1.8} />}
              title="Sign out"
              showChevron={false}
              onPress={handleDefaultSignOut}
            />
          </SettingsGroup>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheetFullBleed: {
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 0,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
    paddingHorizontal: 20,
    paddingBottom: 16,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: "#0B0F19",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarImage: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: "#E4E4E7",
  },
  avatarText: {
    fontSize: 16,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  headerMeta: {
    flex: 1,
    minWidth: 0,
  },
  userName: {
    fontSize: 16.5,
    fontWeight: "700",
    color: "#0B0F19",
    letterSpacing: -0.25,
  },
  userSub: {
    fontSize: 12.5,
    color: "#6B6B6B",
    marginTop: 1,
  },
  metaCaption: {
    fontSize: 12,
    fontWeight: "500",
    color: "#52525B",
    marginTop: 3,
  },
  walletStrip: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginHorizontal: 20,
    marginBottom: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: "#F4F4F5",
  },
  walletLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  walletLabel: {
    fontSize: 13,
    fontWeight: "500",
    color: "#52525B",
  },
  walletAmount: {
    fontSize: 14,
    fontWeight: "700",
    color: "#0B0F19",
  },
  sectionBand: {
    height: 8,
    backgroundColor: "#F4F4F5",
  },
});