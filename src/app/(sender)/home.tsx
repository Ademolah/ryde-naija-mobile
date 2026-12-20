import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Easing,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import {
  ArrowRight,
  Bike,
  Car,
  ChevronLeft,
  ChevronRight,
  LogOut,
  Package,
  Phone,
  RefreshCw,
  Truck,
} from "lucide-react-native";
import { useAuthStore } from "@/store/auth.store";
import { supabase } from "@/lib/supabase";
import { getSocket } from "@/lib/socket";
import { toast } from "@/lib/feedback";
import { Button } from "@/components/ui/Button";

const VEHICLES = [
  { key: "BIKE", label: "Bike", desc: "Documents & small parcels", icon: Bike },
  { key: "MINI_VAN", label: "Van", desc: "Boxes & fragile items", icon: Car },
  { key: "TRUCK", label: "Truck", desc: "Bulk & heavy loads", icon: Truck },
] as const;

const ACTIVE_STATUS_LIST = [
  "FAIRBAND_OPEN",
  "ASSIGNED",
  "RIDER_AT_PICKUP",
  "PICKED_UP",
  "IN_TRANSIT",
  "RIDER_AT_DROPOFF",
] as const;

const HISTORY_STATUS_LIST = ["DELIVERED", "CANCELLED"] as const;

const PAGE_SIZE = 5;

const DELIVERY_SELECT_COLUMNS =
  "id, tracking_code, status, delivery_mode, vehicle_class_requested, sender_offer_fee, agreed_delivery_fee, distance_km, pickup_address, dropoff_address, recipient_name, recipient_phone, pickup_pin, updated_at, assigned_at, picked_up_at, delivered_at";

type HistoryFilter = "ALL" | "DELIVERED" | "CANCELLED";

const FILTER_TABS: { key: HistoryFilter; label: string }[] = [
  { key: "ALL", label: "All" },
  { key: "DELIVERED", label: "Delivered" },
  { key: "CANCELLED", label: "Cancelled" },
];

interface DeliveryListItem {
  id: string;
  tracking_code: string | null;
  status: string;
  delivery_mode: string | null;
  vehicle_class_requested: string | null;
  sender_offer_fee: number | null;
  agreed_delivery_fee: number | null;
  distance_km: number | null;
  pickup_address: string | null;
  dropoff_address: string | null;
  recipient_name: string | null;
  recipient_phone: string | null;
  pickup_pin: string | null;
  updated_at: string | null;
  assigned_at: string | null;
  picked_up_at: string | null;
  delivered_at: string | null;
}

function getStatusMeta(status: string): {
  label: string;
  dotColor: string;
  textColor: string;
  actionLabel?: string;
} {
  switch (status) {
    case "FAIRBAND_OPEN":
      return {
        label: "Finding rider",
        dotColor: "#D97706",
        textColor: "#92400E",
        actionLabel: "Review offers",
      };
    case "ASSIGNED":
      return {
        label: "Rider assigned",
        dotColor: "#059669",
        textColor: "#047857",
        actionLabel: "Track rider",
      };
    case "RIDER_AT_PICKUP":
      return {
        label: "At pickup",
        dotColor: "#059669",
        textColor: "#047857",
        actionLabel: "Share PIN",
      };
    case "PICKED_UP":
      return {
        label: "Picked up",
        dotColor: "#059669",
        textColor: "#047857",
        actionLabel: "Track live",
      };
    case "IN_TRANSIT":
      return {
        label: "In transit",
        dotColor: "#059669",
        textColor: "#047857",
        actionLabel: "Track live",
      };
    case "RIDER_AT_DROPOFF":
      return {
        label: "At drop-off",
        dotColor: "#059669",
        textColor: "#047857",
        actionLabel: "Track live",
      };
    case "DELIVERED":
      return {
        label: "Delivered",
        dotColor: "#059669",
        textColor: "#047857",
      };
    case "CANCELLED":
      return {
        label: "Cancelled",
        dotColor: "#94A3B8",
        textColor: "#64748B",
      };
    default:
      return {
        label: status.replace(/_/g, " "),
        dotColor: "#94A3B8",
        textColor: "#64748B",
      };
  }
}

function normalizeRow(row: {
  id: unknown;
  tracking_code?: unknown;
  status?: unknown;
  delivery_mode?: unknown;
  vehicle_class_requested?: unknown;
  sender_offer_fee?: unknown;
  agreed_delivery_fee?: unknown;
  distance_km?: unknown;
  pickup_address?: unknown;
  dropoff_address?: unknown;
  recipient_name?: unknown;
  recipient_phone?: unknown;
  pickup_pin?: unknown;
  updated_at?: unknown;
  assigned_at?: unknown;
  picked_up_at?: unknown;
  delivered_at?: unknown;
}): DeliveryListItem {
  const numOrNull = (val: unknown): number | null => {
    if (val === null || val === undefined || val === "") return null;
    const parsed = Number(val);
    return Number.isFinite(parsed) ? parsed : null;
  };
  const strOrNull = (val: unknown): string | null =>
    typeof val === "string" && val.trim().length > 0 ? val.trim() : null;

  return {
    id: String(row.id),
    tracking_code: strOrNull(row.tracking_code),
    status: strOrNull(row.status) ?? "FAIRBAND_OPEN",
    delivery_mode: strOrNull(row.delivery_mode),
    vehicle_class_requested: strOrNull(row.vehicle_class_requested),
    sender_offer_fee: numOrNull(row.sender_offer_fee),
    agreed_delivery_fee: numOrNull(row.agreed_delivery_fee),
    distance_km: numOrNull(row.distance_km),
    pickup_address: strOrNull(row.pickup_address),
    dropoff_address: strOrNull(row.dropoff_address),
    recipient_name: strOrNull(row.recipient_name),
    recipient_phone: strOrNull(row.recipient_phone),
    pickup_pin: strOrNull(row.pickup_pin),
    updated_at: strOrNull(row.updated_at),
    assigned_at: strOrNull(row.assigned_at),
    picked_up_at: strOrNull(row.picked_up_at),
    delivered_at: strOrNull(row.delivered_at),
  };
}

function formatNaira(amount: number): string {
  return `₦${Math.round(amount).toLocaleString("en-NG")}`;
}

function formatVehicleLabel(vehicleClass: string | null): string {
  if (vehicleClass === "MINI_VAN") return "Van";
  if (vehicleClass === "TRUCK") return "Truck";
  return "Bike";
}

function formatPhoneDisplay(phone: string): string {
  const trimmed = phone.trim();
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length === 13 && digits.startsWith("234")) {
    return `+234 ${digits.slice(3, 6)} ${digits.slice(6, 9)} ${digits.slice(9)}`;
  }
  if (digits.length === 11 && digits.startsWith("0")) {
    return `${digits.slice(0, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}`;
  }
  return trimmed;
}

function toTelHref(phone: string): string | null {
  const trimmed = phone.trim();
  if (!trimmed) return null;
  const hasPlus = trimmed.startsWith("+");
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length < 7) return null;
  return `tel:${hasPlus ? "+" : ""}${digits}`;
}

function getInitials(name: string | null): string {
  if (!name) return "R";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "R";
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

function formatRelativeTime(iso: string | null): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";

  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return "Just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;

  const diffDays = Math.floor(diffSec / 86400);
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 7) return `${diffDays}d ago`;

  return new Date(ms).toLocaleDateString("en-NG", {
    day: "numeric",
    month: "short",
  });
}

function getTimestamp(item: DeliveryListItem): string | null {
  return (
    item.delivered_at ??
    item.picked_up_at ??
    item.assigned_at ??
    item.updated_at
  );
}

function LiveDot({ color }: { color: string }) {
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 950,
          easing: Easing.out(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 950,
          easing: Easing.in(Easing.ease),
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  return (
    <View style={styles.pulseWrap}>
      <Animated.View
        style={[
          styles.pulseRing,
          {
            backgroundColor: color,
            opacity: pulse.interpolate({
              inputRange: [0, 1],
              outputRange: [0.45, 0],
            }),
            transform: [
              {
                scale: pulse.interpolate({
                  inputRange: [0, 1],
                  outputRange: [1, 2.2],
                }),
              },
            ],
          },
        ]}
      />
      <View style={[styles.pulseCore, { backgroundColor: color }]} />
    </View>
  );
}

function ActiveDeliveryTicket({
  item,
  onPress,
  onCall,
}: {
  item: DeliveryListItem;
  onPress: () => void;
  onCall: (phone: string) => void;
}) {
  const meta = getStatusMeta(item.status);
  const displayFee = item.agreed_delivery_fee ?? item.sender_offer_fee;
  const showPickupPin =
    (item.status === "ASSIGNED" || item.status === "RIDER_AT_PICKUP") &&
    Boolean(item.pickup_pin);
  const recipientName = item.recipient_name ?? "Recipient pending";
  const recipientPhone = item.recipient_phone;
  const timestamp = formatRelativeTime(getTimestamp(item));

  return (
    <Pressable
      onPress={onPress}
      style={styles.activeTicket}
      className="bg-surface rounded-2xl overflow-hidden active:opacity-95"
    >
      {/* Subtle 3px status bar on top-left accent edge */}
      <View
        style={[styles.activeAccentRail, { backgroundColor: meta.dotColor }]}
      />

      <View className="pl-5 pr-4 pt-4 pb-3.5">
        {/* Status + Price */}
        <View className="flex-row items-center justify-between mb-3.5">
          <View className="flex-row items-center gap-2">
            <LiveDot color={meta.dotColor} />
            <Text
              style={{ color: meta.textColor }}
              className="font-semibold text-[13px] tracking-tight"
            >
              {meta.label}
            </Text>
            {timestamp ? (
              <Text className="font-sans text-xs text-slate-secondary">
                · {timestamp}
              </Text>
            ) : null}
          </View>

          {displayFee !== null ? (
            <Text
              style={styles.tabular}
              className="font-bold text-[15px] text-obsidian"
            >
              {formatNaira(displayFee)}
            </Text>
          ) : null}
        </View>

        {/* Crisp Route Spine */}
        <View className="flex-row gap-3 mb-4">
          <View className="items-center pt-1 pb-1">
            <View className="w-2 h-2 rounded-full bg-emerald-brand" />
            <View style={styles.routeStem} />
            <View className="w-2 h-2 rounded-[2px] bg-obsidian" />
          </View>
          <View className="flex-1 justify-between gap-2.5">
            <Text
              numberOfLines={1}
              className="font-medium text-[13px] text-obsidian"
            >
              {item.pickup_address ?? "Pickup location"}
            </Text>
            <Text
              numberOfLines={1}
              className="font-sans text-[13px] text-slate-secondary"
            >
              {item.dropoff_address ?? "Drop-off location"}
            </Text>
          </View>
        </View>

        {/* Recipient Strip */}
        <View className="flex-row items-center justify-between pt-3 pb-3 border-t border-surface-border">
          <View className="flex-row items-center gap-2.5 flex-1 pr-3">
            <View className="w-8 h-8 rounded-full bg-obsidian items-center justify-center">
              <Text className="font-semibold text-[11px] text-white">
                {getInitials(item.recipient_name)}
              </Text>
            </View>
            <View className="flex-1">
              <Text className="font-sans text-[10px] uppercase tracking-wider text-slate-secondary">
                Delivering to
              </Text>
              <Text
                numberOfLines={1}
                className="font-semibold text-[13px] text-obsidian mt-0.5"
              >
                {recipientName}
              </Text>
              {recipientPhone ? (
                <Text
                  style={styles.tabular}
                  numberOfLines={1}
                  className="font-sans text-[11px] text-slate-secondary"
                >
                  {formatPhoneDisplay(recipientPhone)}
                </Text>
              ) : null}
            </View>
          </View>

          {recipientPhone ? (
            <Pressable
              onPress={(e) => {
                e.stopPropagation();
                onCall(recipientPhone);
              }}
              hitSlop={6}
              accessibilityLabel={`Call ${recipientName}`}
              style={styles.callCircle}
              className="active:opacity-70"
            >
              <Phone size={15} color="#0B0F19" strokeWidth={2} />
            </Pressable>
          ) : null}
        </View>

        {/* Footer: Reference / PIN / Action */}
        <View className="flex-row items-center justify-between pt-2.5 border-t border-surface-border">
          <Text
            numberOfLines={1}
            style={styles.tabular}
            className="font-sans text-[11px] text-slate-secondary flex-1 pr-2"
          >
            {[
              item.tracking_code ?? undefined,
              formatVehicleLabel(item.vehicle_class_requested),
              item.distance_km !== null ? `${item.distance_km} km` : undefined,
            ]
              .filter(Boolean)
              .join(" · ")}
          </Text>

          <View className="flex-row items-center gap-2">
            {showPickupPin ? (
              <View className="px-2 py-1 rounded-md bg-obsidian">
                <Text
                  style={styles.tabular}
                  className="font-bold text-[10px] text-white tracking-wider"
                >
                  PIN {item.pickup_pin}
                </Text>
              </View>
            ) : null}
            {meta.actionLabel ? (
              <View className="flex-row items-center gap-0.5">
                <Text className="font-semibold text-xs text-obsidian">
                  {meta.actionLabel}
                </Text>
                <ChevronRight size={14} color="#0B0F19" strokeWidth={2.2} />
              </View>
            ) : null}
          </View>
        </View>
      </View>
    </Pressable>
  );
}

function LedgerRow({
  item,
  isLast,
  onPress,
  onCall,
}: {
  item: DeliveryListItem;
  isLast: boolean;
  onPress: () => void;
  onCall: (phone: string) => void;
}) {
  const meta = getStatusMeta(item.status);
  const isCancelled = item.status === "CANCELLED";
  const displayFee = item.agreed_delivery_fee ?? item.sender_offer_fee;
  const timestamp = formatRelativeTime(getTimestamp(item));
  const recipientName = item.recipient_name ?? "Recipient not provided";
  const recipientPhone = item.recipient_phone;

  return (
    <Pressable
      disabled={isCancelled}
      onPress={onPress}
      style={!isLast ? styles.ledgerDivider : undefined}
      className={`px-4 py-3.5 ${isCancelled ? "opacity-70" : "active:bg-surface-subtle"}`}
    >
      {/* Row 1: Recipient Name + Status Dot | Fee */}
      <View className="flex-row items-center justify-between gap-3">
        <View className="flex-row items-center gap-2 flex-1 pr-1">
          <View
            style={[styles.statusDot, { backgroundColor: meta.dotColor }]}
          />
          <Text
            numberOfLines={1}
            className="font-semibold text-[14px] text-obsidian flex-shrink"
          >
            {recipientName}
          </Text>
          <Text
            style={{ color: meta.textColor }}
            className="font-medium text-[11px]"
          >
            {meta.label}
          </Text>
        </View>

        <View className="flex-row items-center gap-1">
          {displayFee !== null ? (
            <Text
              style={styles.tabular}
              className={`font-bold text-[14px] ${
                isCancelled ? "text-slate-secondary line-through" : "text-obsidian"
              }`}
            >
              {formatNaira(displayFee)}
            </Text>
          ) : null}
          {!isCancelled ? (
            <ChevronRight size={14} color="#94A3B8" strokeWidth={2} />
          ) : null}
        </View>
      </View>

      {/* Row 2: Dialable Phone | Date & Tracking Code */}
      <View className="flex-row items-center justify-between gap-3 mt-1.5 pl-4">
        {recipientPhone ? (
          <Pressable
            onPress={(e) => {
              e.stopPropagation();
              onCall(recipientPhone);
            }}
            hitSlop={6}
            accessibilityLabel={`Call ${recipientName}`}
            className="flex-row items-center gap-1.5 active:opacity-60"
          >
            <Phone size={11} color="#059669" strokeWidth={2.2} />
            <Text
              style={styles.tabular}
              numberOfLines={1}
              className="font-medium text-[12px] text-obsidian"
            >
              {formatPhoneDisplay(recipientPhone)}
            </Text>
          </Pressable>
        ) : (
          <Text className="font-sans text-[11px] text-slate-secondary">
            No phone saved
          </Text>
        )}

        <Text
          style={styles.tabular}
          numberOfLines={1}
          className="font-sans text-[11px] text-slate-secondary"
        >
          {[timestamp || undefined, item.tracking_code ?? undefined]
            .filter(Boolean)
            .join(" · ")}
        </Text>
      </View>

      {/* Row 3: Compact Route Summary */}
      <View className="flex-row items-center justify-between gap-3 mt-1.5 pl-4">
        <Text
          numberOfLines={1}
          className="font-sans text-[12px] text-slate-secondary flex-1"
        >
          {item.pickup_address ?? "Pickup"} → {item.dropoff_address ?? "Drop-off"}
        </Text>
        <Text
          style={styles.tabular}
          className="font-sans text-[11px] text-slate-secondary"
        >
          {[
            formatVehicleLabel(item.vehicle_class_requested),
            item.distance_km !== null ? `${item.distance_km} km` : undefined,
          ]
            .filter(Boolean)
            .join(" · ")}
        </Text>
      </View>
    </Pressable>
  );
}

export default function SenderHomeScreen() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const signOut = useAuthStore((s) => s.signOut);

  const [activeDeliveries, setActiveDeliveries] = useState<DeliveryListItem[]>(
    []
  );
  const [historyItems, setHistoryItems] = useState<DeliveryListItem[]>([]);
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>("ALL");
  const [page, setPage] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isPageLoading, setIsPageLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  // Refs avoid stale closures inside socket listeners and drop out-of-order responses
  const pageRef = useRef(1);
  const filterRef = useRef<HistoryFilter>("ALL");
  const historyReqIdRef = useRef(0);
  const activeReqIdRef = useRef(0);

  pageRef.current = page;
  filterRef.current = historyFilter;

  const fadeAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(12)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 380,
        useNativeDriver: true,
      }),
      Animated.timing(slideAnim, {
        toValue: 0,
        duration: 380,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();
  }, [fadeAnim, slideAnim]);

  const fetchActiveDeliveries = useCallback(async () => {
    if (!user?.id) {
      setActiveDeliveries([]);
      return;
    }

    const reqId = ++activeReqIdRef.current;
    const { data, error } = await supabase
      .from("deliveries")
      .select(DELIVERY_SELECT_COLUMNS)
      .eq("sender_id", user.id)
      .in("status", [...ACTIVE_STATUS_LIST])
      .order("updated_at", { ascending: false, nullsFirst: false })
      .order("id", { ascending: false })
      .limit(15);

    if (reqId !== activeReqIdRef.current) return;

    if (error) {
      if (__DEV__) {
        console.warn("[SENDER_HOME] active fetch error:", error.message);
      }
      return;
    }

    setActiveDeliveries((data ?? []).map(normalizeRow));
  }, [user?.id]);

  const fetchHistoryPage = useCallback(
    async (
      targetPage: number,
      targetFilter: HistoryFilter,
      options?: { showSpinner?: boolean; clamped?: boolean }
    ) => {
      if (!user?.id) {
        setHistoryItems([]);
        setTotalCount(0);
        setIsInitialLoading(false);
        setIsPageLoading(false);
        return;
      }

      const reqId = ++historyReqIdRef.current;
      if (options?.showSpinner) setIsPageLoading(true);
      setFetchError(null);

      try {
        const statuses =
          targetFilter === "ALL" ? [...HISTORY_STATUS_LIST] : [targetFilter];
        const from = (targetPage - 1) * PAGE_SIZE;
        const to = from + PAGE_SIZE - 1;

        const { data, count, error } = await supabase
          .from("deliveries")
          .select(DELIVERY_SELECT_COLUMNS, { count: "exact" })
          .eq("sender_id", user.id)
          .in("status", statuses)
          .order("updated_at", { ascending: false, nullsFirst: false })
          .order("id", { ascending: false })
          .range(from, to);

        if (reqId !== historyReqIdRef.current) return;

        if (error) {
          if (__DEV__) {
            console.warn("[SENDER_HOME] history fetch error:", error.message);
          }
          setFetchError("Could not load your shipments.");
          return;
        }

        const total = count ?? 0;
        const maxPage = Math.max(1, Math.ceil(total / PAGE_SIZE));

        if (!options?.clamped && targetPage > maxPage && total > 0) {
          setPage(maxPage);
          await fetchHistoryPage(maxPage, targetFilter, {
            showSpinner: options?.showSpinner,
            clamped: true,
          });
          return;
        }

        setTotalCount(total);
        setHistoryItems((data ?? []).map(normalizeRow));
      } catch (err) {
        if (reqId !== historyReqIdRef.current) return;
        if (__DEV__) {
          console.warn("[SENDER_HOME] unexpected history error:", err);
        }
        setFetchError("Could not load your shipments.");
      } finally {
        if (reqId === historyReqIdRef.current) {
          setIsInitialLoading(false);
          setIsPageLoading(false);
        }
      }
    },
    [user?.id]
  );

  // Refetch active + current history page whenever sender returns to Home
  useFocusEffect(
    useCallback(() => {
      void Promise.all([
        fetchActiveDeliveries(),
        fetchHistoryPage(pageRef.current, filterRef.current),
      ]);
    }, [fetchActiveDeliveries, fetchHistoryPage])
  );

  // Live updates via Socket.IO
  useEffect(() => {
    if (!user?.id) return;

    let mounted = true;
    let socketRef: Awaited<ReturnType<typeof getSocket>> | null = null;

    const handleLiveUpdate = () => {
      if (!mounted) return;
      void Promise.all([
        fetchActiveDeliveries(),
        fetchHistoryPage(pageRef.current, filterRef.current),
      ]);
    };

    const connect = async () => {
      try {
        const socket = await getSocket();
        if (!mounted) return;
        socketRef = socket;

        socket.off("delivery:assigned", handleLiveUpdate);
        socket.off("delivery:status_changed", handleLiveUpdate);
        socket.on("delivery:assigned", handleLiveUpdate);
        socket.on("delivery:status_changed", handleLiveUpdate);
      } catch {
        // Focus effect and pull-to-refresh still handle updates
      }
    };

    void connect();
    return () => {
      mounted = false;
      if (socketRef) {
        socketRef.off("delivery:assigned", handleLiveUpdate);
        socketRef.off("delivery:status_changed", handleLiveUpdate);
      }
    };
  }, [user?.id, fetchActiveDeliveries, fetchHistoryPage]);

  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await Promise.all([
        fetchActiveDeliveries(),
        fetchHistoryPage(pageRef.current, filterRef.current),
      ]);
    } finally {
      setIsRefreshing(false);
    }
  }, [fetchActiveDeliveries, fetchHistoryPage]);

  const handleSelectFilter = useCallback(
    (nextFilter: HistoryFilter) => {
      if (nextFilter === historyFilter) return;
      setHistoryFilter(nextFilter);
      setPage(1);
      void fetchHistoryPage(1, nextFilter, { showSpinner: true });
    },
    [historyFilter, fetchHistoryPage]
  );

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const rangeStart = totalCount === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const rangeEnd = Math.min(page * PAGE_SIZE, totalCount);

  const handleChangePage = useCallback(
    (nextPage: number) => {
      if (isPageLoading || nextPage < 1 || nextPage > totalPages) return;
      setPage(nextPage);
      void fetchHistoryPage(nextPage, historyFilter, { showSpinner: true });
    },
    [isPageLoading, totalPages, historyFilter, fetchHistoryPage]
  );

  const handleCallRecipient = useCallback(async (phone: string) => {
    const href = toTelHref(phone);
    if (!href) {
      toast.error(
        "Invalid phone number",
        "No dialable number is saved for this recipient."
      );
      return;
    }

    try {
      await Linking.openURL(href);
    } catch {
      toast.error(
        "Dialer unavailable",
        `Call ${formatPhoneDisplay(phone)} directly from your phone app.`
      );
    }
  }, []);

  const handleOpenDelivery = useCallback(
    (item: DeliveryListItem) => {
      if (item.status === "CANCELLED") return;

      if (item.status === "FAIRBAND_OPEN") {
        router.push({
          pathname: "/(sender)/bidding/[id]",
          params: {
            id: item.id,
            trackingCode: item.tracking_code ?? "",
          },
        });
        return;
      }

      router.push({
        pathname: "/(sender)/track/[id]",
        params: {
          id: item.id,
          trackingCode: item.tracking_code ?? "",
          pickupPin: item.pickup_pin ?? "",
        },
      });
    },
    [router]
  );

  const handleSignOut = async () => {
    await signOut();
    router.replace("/(auth)/onboarding");
  };

  const firstName = user?.full_name?.split(" ")[0] ?? "there";

  return (
    <SafeAreaView className="flex-1 bg-surface">
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 36 }}
        className="px-5 pt-3"
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => void handleRefresh()}
            tintColor="#059669"
            colors={["#059669"]}
          />
        }
      >
        {/* Header */}
        <View className="flex-row items-center justify-between mb-7">
          <View>
            <Text className="font-sans text-[11px] uppercase tracking-widest text-slate-secondary">
              Lagos Dispatch
            </Text>
            <Text className="font-bold text-2xl tracking-tight text-obsidian mt-0.5">
              {firstName}
            </Text>
          </View>
          <Pressable
            onPress={handleSignOut}
            hitSlop={10}
            accessibilityLabel="Sign out"
            className="w-10 h-10 rounded-full border border-surface-border items-center justify-center bg-surface active:bg-surface-subtle"
          >
            <LogOut size={16} color="#0B0F19" strokeWidth={1.8} />
          </Pressable>
        </View>

        <Animated.View
          style={{
            opacity: fadeAnim,
            transform: [{ translateY: slideAnim }],
          }}
        >
          {/* Headline */}
          <Text className="font-bold text-[28px] leading-[34px] tracking-tight text-obsidian mb-2">
            Where are we sending today?
          </Text>
          <Text className="font-sans text-[14px] leading-[20px] text-slate-secondary mb-5">
            Upfront rider offers. Verified PIN handover. Live tracking to the doorstep.
          </Text>

          {/* Primary Action */}
          <Pressable
            onPress={() => router.push("/(sender)/create-delivery")}
            className="flex-row items-center justify-between h-14 px-5 rounded-2xl bg-obsidian mb-7 active:opacity-90"
          >
            <Text className="font-bold text-[15px] text-surface tracking-tight">
              Send a package
            </Text>
            <ArrowRight size={19} color="#FFFFFF" strokeWidth={2.2} />
          </Pressable>

          {/* Vehicle Selector */}
          <Text className="font-semibold text-[11px] uppercase tracking-widest text-slate-secondary mb-2.5">
            Vehicle size
          </Text>
          <View className="flex-row gap-2.5 mb-8">
            {VEHICLES.map((item) => {
              const Icon = item.icon;
              return (
                <Pressable
                  key={item.key}
                  onPress={() =>
                    router.push({
                      pathname: "/(sender)/create-delivery",
                      params: { vehicleClass: item.key },
                    })
                  }
                  className="flex-1 px-3.5 py-3.5 rounded-2xl bg-surface border border-surface-border active:bg-surface-subtle"
                >
                  <Icon size={18} color="#0B0F19" strokeWidth={1.7} />
                  <Text className="font-semibold text-[13px] text-obsidian mt-3">
                    {item.label}
                  </Text>
                  <Text
                    numberOfLines={2}
                    className="font-sans text-[11px] text-slate-secondary mt-0.5 leading-4"
                  >
                    {item.desc}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* Ongoing Deliveries */}
          {activeDeliveries.length > 0 ? (
            <View className="mb-8">
              <View className="flex-row items-center justify-between mb-2.5">
                <Text className="font-semibold text-[11px] uppercase tracking-widest text-slate-secondary">
                  {activeDeliveries.length === 1
                    ? "Ongoing delivery"
                    : "Ongoing deliveries"}
                </Text>
                <Text
                  style={styles.tabular}
                  className="font-semibold text-[11px] text-emerald-dark"
                >
                  {activeDeliveries.length} live
                </Text>
              </View>
              <View className="gap-3">
                {activeDeliveries.map((item) => (
                  <ActiveDeliveryTicket
                    key={item.id}
                    item={item}
                    onPress={() => handleOpenDelivery(item)}
                    onCall={(phone) => void handleCallRecipient(phone)}
                  />
                ))}
              </View>
            </View>
          ) : null}

          {/* Past Deliveries Ledger with Server-Side Pagination */}
          <View>
            <View className="flex-row items-center justify-between mb-2.5">
              <View className="flex-row items-center gap-2">
                <Text className="font-semibold text-[11px] uppercase tracking-widest text-slate-secondary">
                  Shipments
                </Text>
                {!isInitialLoading && totalCount > 0 ? (
                  <Text
                    style={styles.tabular}
                    className="font-medium text-[11px] text-slate-secondary"
                  >
                    ({totalCount})
                  </Text>
                ) : null}
              </View>

              {isPageLoading ? (
                <ActivityIndicator size="small" color="#0B0F19" />
              ) : null}
            </View>

            {/* Underline Filter Tabs */}
            <View style={styles.tabBar} className="flex-row gap-5 mb-3">
              {FILTER_TABS.map((tab) => {
                const selected = historyFilter === tab.key;
                return (
                  <Pressable
                    key={tab.key}
                    onPress={() => handleSelectFilter(tab.key)}
                    accessibilityRole="tab"
                    accessibilityState={{ selected }}
                    className="pb-2"
                    style={selected ? styles.tabActive : undefined}
                  >
                    <Text
                      className={`text-[13px] ${
                        selected
                          ? "font-semibold text-obsidian"
                          : "font-medium text-slate-secondary"
                      }`}
                    >
                      {tab.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {isInitialLoading ? (
              <View style={styles.ledgerFrame}>
                {[0, 1, 2].map((idx) => (
                  <View
                    key={idx}
                    style={idx < 2 ? styles.ledgerDivider : undefined}
                    className="px-4 py-3.5 gap-2"
                  >
                    <View className="flex-row justify-between">
                      <View className="h-3.5 w-36 rounded bg-surface-subtle" />
                      <View className="h-3.5 w-16 rounded bg-surface-subtle" />
                    </View>
                    <View className="h-3 w-28 rounded bg-surface-subtle" />
                    <View className="h-3 w-4/5 rounded bg-surface-subtle" />
                  </View>
                ))}
              </View>
            ) : fetchError ? (
              <View
                style={styles.ledgerFrame}
                className="p-6 items-center bg-surface"
              >
                <Text className="font-semibold text-sm text-obsidian">
                  {fetchError}
                </Text>
                <Text className="font-sans text-xs text-slate-secondary text-center mt-1 mb-4">
                  Pull down or tap retry to reload your history.
                </Text>
                <Pressable
                  onPress={() =>
                    void fetchHistoryPage(page, historyFilter, {
                      showSpinner: true,
                    })
                  }
                  className="flex-row items-center gap-2 h-10 px-4 rounded-xl border border-surface-border bg-surface-subtle active:opacity-80"
                >
                  <RefreshCw size={13} color="#0B0F19" strokeWidth={2.2} />
                  <Text className="font-semibold text-xs text-obsidian">
                    Retry
                  </Text>
                </Pressable>
              </View>
            ) : historyItems.length > 0 ? (
              <View style={styles.ledgerFrame}>
                <View style={isPageLoading ? styles.loadingDim : undefined}>
                  {historyItems.map((item, idx) => (
                    <LedgerRow
                      key={item.id}
                      item={item}
                      isLast={idx === historyItems.length - 1}
                      onPress={() => handleOpenDelivery(item)}
                      onCall={(phone) => void handleCallRecipient(phone)}
                    />
                  ))}
                </View>

                {/* Production Pagination Footer */}
                <View style={styles.paginationFooter}>
                  <Text
                    style={styles.tabular}
                    className="font-medium text-[12px] text-slate-secondary"
                  >
                    {rangeStart}–{rangeEnd} of {totalCount}
                  </Text>

                  {totalPages > 1 ? (
                    <View className="flex-row items-center gap-2">
                      <Pressable
                        disabled={page <= 1 || isPageLoading}
                        onPress={() => handleChangePage(page - 1)}
                        accessibilityLabel="Previous page"
                        style={[
                          styles.pageBtn,
                          (page <= 1 || isPageLoading) && styles.pageBtnDisabled,
                        ]}
                      >
                        <ChevronLeft
                          size={15}
                          color="#0B0F19"
                          strokeWidth={2.2}
                        />
                      </Pressable>

                      <Text
                        style={styles.tabular}
                        className="font-semibold text-[12px] text-obsidian min-w-[44px] text-center"
                      >
                        {page} / {totalPages}
                      </Text>

                      <Pressable
                        disabled={page >= totalPages || isPageLoading}
                        onPress={() => handleChangePage(page + 1)}
                        accessibilityLabel="Next page"
                        style={[
                          styles.pageBtn,
                          (page >= totalPages || isPageLoading) &&
                            styles.pageBtnDisabled,
                        ]}
                      >
                        <ChevronRight
                          size={15}
                          color="#0B0F19"
                          strokeWidth={2.2}
                        />
                      </Pressable>
                    </View>
                  ) : (
                    <Text className="font-sans text-[11px] text-slate-secondary">
                      Page 1 of 1
                    </Text>
                  )}
                </View>
              </View>
            ) : (
              <View
                style={styles.ledgerFrame}
                className="p-6 items-center bg-surface"
              >
                <Package size={20} color="#94A3B8" strokeWidth={1.6} />
                <Text className="font-semibold text-sm text-obsidian mt-3">
                  {historyFilter === "ALL"
                    ? "No completed deliveries yet"
                    : historyFilter === "DELIVERED"
                      ? "No delivered orders yet"
                      : "No cancelled orders"}
                </Text>
                <Text className="font-sans text-xs text-slate-secondary text-center mt-1 mb-4 leading-5">
                  {historyFilter === "ALL"
                    ? "Completed and cancelled shipments appear here with recipient details."
                    : "Switch back to All to inspect your full shipment history."}
                </Text>
                {historyFilter === "ALL" ? (
                  <Button
                    label="Book a delivery"
                    variant="secondary"
                    onPress={() => router.push("/(sender)/create-delivery")}
                    className="h-10 px-5 rounded-xl"
                  />
                ) : (
                  <Pressable
                    onPress={() => handleSelectFilter("ALL")}
                    className="h-9 px-4 rounded-lg border border-surface-border bg-surface-subtle items-center justify-center"
                  >
                    <Text className="font-semibold text-xs text-obsidian">
                      View all shipments
                    </Text>
                  </Pressable>
                )}
              </View>
            )}
          </View>
        </Animated.View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  tabular: {
    fontVariant: ["tabular-nums"],
  },
  activeTicket: {
    borderWidth: 1,
    borderColor: "#E2E8F0",
    shadowColor: "#0B0F19",
    shadowOpacity: 0.06,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  activeAccentRail: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    width: 3.5,
  },
  routeStem: {
    width: 1.5,
    flex: 1,
    minHeight: 16,
    backgroundColor: "#CBD5E1",
    marginVertical: 3,
  },
  callCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    alignItems: "center",
    justifyContent: "center",
  },
  pulseWrap: {
    width: 8,
    height: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  pulseRing: {
    position: "absolute",
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  pulseCore: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  tabBar: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#E2E8F0",
  },
  tabActive: {
    borderBottomWidth: 2,
    borderBottomColor: "#0B0F19",
    marginBottom: -StyleSheet.hairlineWidth,
  },
  ledgerFrame: {
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 16,
    backgroundColor: "#FFFFFF",
    overflow: "hidden",
  },
  ledgerDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#E2E8F0",
  },
  loadingDim: {
    opacity: 0.5,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  paginationFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 11,
    backgroundColor: "#F8FAFC",
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#E2E8F0",
  },
  pageBtn: {
    width: 34,
    height: 34,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  pageBtnDisabled: {
    opacity: 0.35,
  },
});