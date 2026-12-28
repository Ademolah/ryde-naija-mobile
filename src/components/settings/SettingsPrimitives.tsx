import { useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  Linking,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import { ChevronRight } from "lucide-react-native";

export const SUPPORT_CONFIG = {
  whatsapp: (process.env.EXPO_PUBLIC_SUPPORT_WHATSAPP || "2347087937649").replace(/\D/g, ""),
  email: process.env.EXPO_PUBLIC_SUPPORT_EMAIL || "support@senddly.com",
  phone: process.env.EXPO_PUBLIC_SUPPORT_PHONE || "+2347087937649",
  displayPhone: "+234 708 793 7649",
  hoursLabel: "24/7 support",
  responseTimeLabel: "Available 24 hours · Fastest on WhatsApp",
  helpUrl: "https://senddly.com/help",
  termsUrl: "https://senddly.com/terms",
  privacyUrl: "https://senddly.com/privacy",
  refundUrl: "https://senddly.com/refunds",
} as const;

export type IconTone = "neutral" | "emerald" | "amber" | "red";
export type StatusTone = "emerald" | "amber" | "red" | "obsidian" | "neutral";

export function extractApiError(err: unknown, fallback: string): string {
  const axiosData = (
    err as {
      response?: {
        data?: { message?: string; error?: { message?: string } };
      };
    }
  )?.response?.data;
  if (typeof axiosData?.message === "string" && axiosData.message.trim()) {
    return axiosData.message;
  }
  if (
    typeof axiosData?.error?.message === "string" &&
    axiosData.error.message.trim()
  ) {
    return axiosData.error.message;
  }
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

export function formatNairaExact(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `₦${safe.toLocaleString("en-NG", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatRoleLabel(role: string | null | undefined): string {
  switch (String(role ?? "SENDER").toUpperCase()) {
    case "RIDER":
      return "Courier";
    case "MERCHANT":
      return "Merchant";
    case "FLEET_OWNER":
      return "Fleet Owner";
    case "ADMIN":
      return "Admin";
    default:
      return "Sender";
  }
}

export function formatChangeRequestLabel(type: string): string {
  switch (String(type).toUpperCase()) {
    case "VEHICLE_CHANGE":
      return "Vehicle change";
    case "OPERATING_CITY_CHANGE":
      return "Operating city change";
    case "LEGAL_NAME_CHANGE":
      return "Legal name change";
    case "KYC_CORRECTION":
      return "KYC correction";
    case "PHONE_CHANGE":
      return "Phone number change";
    case "EMAIL_CHANGE":
      return "Email address change";
    default:
      return "Account update request";
  }
}

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  return new Date(ms).toLocaleDateString("en-NG", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function getInitials(
  name: string | null | undefined,
  fallback = "S"
): string {
  if (!name) return fallback;
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return fallback;
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

export async function openExternalUrl(
  url: string,
  onFallback?: () => void
): Promise<void> {
  try {
    const canOpen = await Linking.canOpenURL(url);
    if (canOpen) {
      await Linking.openURL(url);
      return;
    }
    await Linking.openURL(url);
  } catch {
    onFallback?.();
  }
}

export function SectionLabel({
  title,
  rightText,
}: {
  title: string;
  rightText?: string;
}) {
  return (
    <View style={primitiveStyles.sectionHeader}>
      <Text style={primitiveStyles.sectionTitle}>{title}</Text>
      {rightText ? (
        <Text style={[primitiveStyles.sectionRight, primitiveStyles.tabular]}>
          {rightText}
        </Text>
      ) : null}
    </View>
  );
}

export function SettingsGroup({ children }: { children: ReactNode }) {
  return <View style={primitiveStyles.group}>{children}</View>;
}

export function SettingsDivider({
  inset = true,
}: {
  inset?: boolean | number;
}) {
  const marginLeft =
    typeof inset === "number" ? inset : inset ? 56 : 0;
  return (
    <View
      style={[
        primitiveStyles.divider,
        marginLeft > 0 ? { marginLeft } : null,
      ]}
    />
  );
}

/** Monochrome text-only status label — zero dots, zero colored pill fills. */
export function StatusPill({
  label,
  tone = "neutral",
}: {
  label: string;
  tone?: StatusTone;
}) {
  const isCritical = tone === "red";
  const isAttention = tone === "amber" || tone === "obsidian";

  return (
    <Text
      numberOfLines={1}
      style={[
        primitiveStyles.statusLabel,
        isAttention && primitiveStyles.statusLabelStrong,
        isCritical && primitiveStyles.statusLabelCritical,
      ]}
    >
      {label}
    </Text>
  );
}

export function SettingsRow({
  icon,
  title,
  subtitle,
  value,
  badge,
  danger = false,
  loading = false,
  disabled = false,
  showChevron,
  onPress,
}: {
  icon?: ReactNode;
  iconTone?: IconTone;
  title: string;
  subtitle?: string;
  value?: string;
  badge?: ReactNode;
  danger?: boolean;
  loading?: boolean;
  disabled?: boolean;
  showChevron?: boolean;
  onPress?: () => void;
}) {
  const [pressed, setPressed] = useState(false);
  const interactive = Boolean(onPress) && !disabled && !loading;
  const shouldShowChevron =
    showChevron !== undefined ? showChevron : Boolean(onPress);

  const rowContent = (
    <View
      style={[
        primitiveStyles.row,
        pressed && interactive && primitiveStyles.rowPressed,
        disabled && primitiveStyles.rowDisabled,
      ]}
    >
      {icon ? <View style={primitiveStyles.iconSlot}>{icon}</View> : null}

      <View style={primitiveStyles.rowTextCol}>
        <Text
          numberOfLines={1}
          style={[
            primitiveStyles.rowTitle,
            danger && primitiveStyles.rowTitleDanger,
          ]}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text numberOfLines={2} style={primitiveStyles.rowSubtitle}>
            {subtitle}
          </Text>
        ) : null}
      </View>

      <View style={primitiveStyles.rowRight}>
        {loading ? (
          <ActivityIndicator
            size="small"
            color={danger ? "#C62828" : "#111827"}
          />
        ) : (
          <>
            {value ? (
              <Text
                numberOfLines={1}
                style={[primitiveStyles.rowValue, primitiveStyles.tabular]}
              >
                {value}
              </Text>
            ) : null}
            {badge}
            {shouldShowChevron ? (
              <ChevronRight
                size={17}
                color={danger ? "#D4A3A3" : "#C4C7CC"}
                strokeWidth={1.9}
              />
            ) : null}
          </>
        )}
      </View>
    </View>
  );

  if (!onPress) {
    return rowContent;
  }

  return (
    <Pressable
      onPress={onPress}
      disabled={!interactive}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      accessibilityRole="button"
      accessibilityLabel={title}
    >
      {rowContent}
    </Pressable>
  );
}

export function SettingsToggleRow({
  icon,
  title,
  subtitle,
  value,
  disabled = false,
  onValueChange,
}: {
  icon?: ReactNode;
  iconTone?: IconTone;
  title: string;
  subtitle?: string;
  value: boolean;
  disabled?: boolean;
  onValueChange: (next: boolean) => void;
}) {
  return (
    <View
      style={[
        primitiveStyles.row,
        disabled && primitiveStyles.rowDisabled,
      ]}
    >
      {icon ? <View style={primitiveStyles.iconSlot}>{icon}</View> : null}

      <View style={primitiveStyles.rowTextCol}>
        <Text numberOfLines={1} style={primitiveStyles.rowTitle}>
          {title}
        </Text>
        {subtitle ? (
          <Text numberOfLines={2} style={primitiveStyles.rowSubtitle}>
            {subtitle}
          </Text>
        ) : null}
      </View>

      <Switch
        value={value}
        disabled={disabled}
        onValueChange={onValueChange}
        trackColor={{ false: "#E2E2E6", true: "#0B0F19" }}
        thumbColor="#FFFFFF"
        ios_backgroundColor="#E2E2E6"
      />
    </View>
  );
}

export const primitiveStyles = StyleSheet.create({
  tabular: {
    fontVariant: ["tabular-nums"],
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingTop: 22,
    paddingBottom: 6,
    backgroundColor: "#FFFFFF",
    borderTopWidth: 8,
    borderTopColor: "#F4F4F5",
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: "600",
    color: "#6B6B6B",
    letterSpacing: -0.1,
  },
  sectionRight: {
    fontSize: 12.5,
    fontWeight: "500",
    color: "#8E8E93",
  },
  group: {
    backgroundColor: "#FFFFFF",
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: "#EAEAEA",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    minHeight: 56,
    paddingHorizontal: 20,
    paddingVertical: 14,
    backgroundColor: "#FFFFFF",
  },
  rowPressed: {
    backgroundColor: "#F5F5F5",
  },
  rowDisabled: {
    opacity: 0.42,
  },
  iconSlot: {
    width: 22,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  rowTextCol: {
    flex: 1,
    minWidth: 0,
    justifyContent: "center",
  },
  rowTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: "500",
    color: "#0B0F19",
    letterSpacing: -0.15,
  },
  rowTitleDanger: {
    color: "#C62828",
  },
  rowSubtitle: {
    fontSize: 12.5,
    lineHeight: 17,
    color: "#6B6B6B",
    marginTop: 2,
  },
  rowRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexShrink: 0,
    marginLeft: 8,
  },
  rowValue: {
    fontSize: 14,
    fontWeight: "500",
    color: "#0B0F19",
  },
  statusLabel: {
    fontSize: 13,
    fontWeight: "500",
    color: "#6B6B6B",
    letterSpacing: -0.1,
  },
  statusLabelStrong: {
    fontWeight: "600",
    color: "#0B0F19",
  },
  statusLabelCritical: {
    fontWeight: "600",
    color: "#C62828",
  },
  // Shared bottom-sheet & modal styles
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.45)",
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: "#FFFFFF",
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 20,
    paddingTop: 10,
  },
  handle: {
    alignSelf: "center",
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: "#D4D4D8",
    marginBottom: 16,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 16,
  },
  sheetTitle: {
    fontSize: 19,
    fontWeight: "700",
    color: "#0B0F19",
    letterSpacing: -0.35,
  },
  sheetCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "#F4F4F5",
    alignItems: "center",
    justifyContent: "center",
  },
});