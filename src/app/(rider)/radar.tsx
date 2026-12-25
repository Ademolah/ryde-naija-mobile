import { useCallback, useEffect, useRef, useState } from "react";
import {
  Animated,
  Easing,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import * as Location from "expo-location";
import {
  ChevronDown,
  Clock,
  MapPin,
  Minus,
  Navigation,
  Plus,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
  X,
} from "lucide-react-native";
import { api } from "@/lib/api";
import { formatCourierVehicleSummary } from "@/lib/auth-routing";
import { confirmAction, toast } from "@/lib/feedback";
import { getSocket } from "@/lib/socket";
import { useAuthStore } from "@/store/auth.store";
import { Button } from "@/components/ui/Button";
import { AccountMenuSheet } from "@/components/settings/AccountMenuSheet";
import { getInitials } from "@/components/settings/SettingsPrimitives";

type CityCode = "LOS" | "ABV" | "PHC";

interface DeliveryRequest {
  deliveryId: string;
  trackingCode: string;
  deliveryMode: "EXPRESS" | "SMART_BATCH";
  packageCategory?: string;
  pickupAddress: string;
  dropoffAddress: string;
  distanceKm: number;
  senderOfferFee: number;
  fairbandFloor: number;
  fairbandCeiling: number;
  isPod?: boolean;
}

interface PendingBidState {
  offeredFee: number;
  etaMinutes: number;
  expiresAtMs: number;
  totalMs: number;
  expired: boolean;
}

const MOTORIZED_ETA_OPTIONS = [5, 10, 15, 20];
const BICYCLE_ETA_OPTIONS = [10, 15, 20, 30];
const FALLBACK_BID_TTL_MS = 15_000;

function extractErrorMessage(err: unknown, fallback: string): string {
  const axiosData = (
    err as {
      response?: {
        data?: { message?: string; error?: { message?: string } };
      };
    }
  )?.response?.data;
  if (axiosData?.message) return axiosData.message;
  if (axiosData?.error?.message) return axiosData.error.message;
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === "object" && err !== null && "message" in err) {
    return String((err as { message: unknown }).message);
  }
  return fallback;
}

function formatNaira(amount: number): string {
  return `₦${Math.round(amount).toLocaleString("en-NG")}`;
}

function buildIncreaseChips(
  senderOffer: number,
  ceiling: number
): Array<{ label: string; value: number }> {
  const chips: Array<{ label: string; value: number }> = [];
  const steps = [100, 200, 500, 1000];

  for (const step of steps) {
    const candidate = senderOffer + step;
    if (candidate < ceiling && chips.length < 3) {
      chips.push({ label: `+₦${step.toLocaleString("en-NG")}`, value: candidate });
    }
  }

  if (ceiling > senderOffer) {
    chips.push({ label: "Max", value: ceiling });
  }

  return chips;
}

function CountdownProgressBar({
  expiresAtMs,
  totalMs,
  onExpire,
}: {
  expiresAtMs: number;
  totalMs: number;
  onExpire?: () => void;
}) {
  const safeTotal = Math.max(1000, totalMs);
  const progressAnim = useRef(
    new Animated.Value(
      Math.max(0, Math.min(1, (expiresAtMs - Date.now()) / safeTotal))
    )
  ).current;
  const [secondsLeft, setSecondsLeft] = useState(() =>
    Math.max(0, Math.ceil((expiresAtMs - Date.now()) / 1000))
  );
  const onExpireRef = useRef(onExpire);
  onExpireRef.current = onExpire;
  const firedRef = useRef(false);

  useEffect(() => {
    firedRef.current = false;
    const remaining = Math.max(0, expiresAtMs - Date.now());
    progressAnim.setValue(Math.max(0, Math.min(1, remaining / safeTotal)));

    if (remaining <= 0) {
      setSecondsLeft(0);
      if (!firedRef.current) {
        firedRef.current = true;
        onExpireRef.current?.();
      }
      return;
    }

    const anim = Animated.timing(progressAnim, {
      toValue: 0,
      duration: remaining,
      easing: Easing.linear,
      useNativeDriver: false,
    });
    anim.start();

    const interval = setInterval(() => {
      const rem = expiresAtMs - Date.now();
      setSecondsLeft(Math.max(0, Math.ceil(rem / 1000)));
      if (rem <= 0) {
        clearInterval(interval);
        if (!firedRef.current) {
          firedRef.current = true;
          onExpireRef.current?.();
        }
      }
    }, 250);

    return () => {
      anim.stop();
      clearInterval(interval);
    };
  }, [expiresAtMs, safeTotal, progressAnim]);

  const ratio = Math.max(0, Math.min(1, (secondsLeft * 1000) / safeTotal));
  const barColor =
    ratio > 0.45 ? "#059669" : ratio > 0.25 ? "#D97706" : "#DC2626";

  const widthInterpolate = progressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ["0%", "100%"],
  });

  return (
    <View>
      <View className="flex-row items-center justify-between mb-1.5">
        <View className="flex-row items-center gap-1">
          <Clock size={12} color={barColor} strokeWidth={2.2} />
          <Text style={{ color: barColor }} className="font-semibold text-xs">
            {secondsLeft > 0
              ? `Waiting for sender · ${secondsLeft}s`
              : "Offer expired"}
          </Text>
        </View>
        <Text className="font-sans text-[11px] text-slate-secondary">
          Binding offer
        </Text>
      </View>
      <View style={styles.progressTrack}>
        <Animated.View
          style={[
            styles.progressFill,
            { width: widthInterpolate, backgroundColor: barColor },
          ]}
        />
      </View>
    </View>
  );
}

export default function RiderRadarScreen() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const fetchMe = useAuthStore((s) => s.fetchMe);
  const signOut = useAuthStore((s) => s.signOut);

  const cityCode: CityCode = "LOS";
  const vehicleClass = user?.vehicle_class;
  const bikeType = user?.bike_type ?? null;
  const fuelType = user?.vehicle_fuel_type;
  const fleetTag = user?.fleet_tag ?? null;
  const plateNumber = user?.plate_number ?? null;
  const isBicycle = vehicleClass === "BIKE" && bikeType === "BICYCLE";
  const bicycleRangeKm = fuelType === "EV" ? 8 : 5;
  const etaOptions = isBicycle ? BICYCLE_ETA_OPTIONS : MOTORIZED_ETA_OPTIONS;
  const defaultEta = isBicycle ? 15 : 10;

  const kycStatus = String(user?.rider_kyc_status ?? "PENDING").toUpperCase();
  const isApproved = kycStatus === "APPROVED" && Boolean(vehicleClass);

  const [isOnline, setIsOnline] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [requests, setRequests] = useState<DeliveryRequest[]>([]);
  const [biddingId, setBiddingId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [offerDrafts, setOfferDrafts] = useState<Record<string, string>>({});
  const [etaDrafts, setEtaDrafts] = useState<Record<string, number>>({});
  const [pendingBids, setPendingBids] = useState<Record<string, PendingBidState>>({});

  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [failedAvatarUrl, setFailedAvatarUrl] = useState<string | null>(null);

  // Enforce NIN + vehicle onboarding before accessing dispatch radar
  useEffect(() => {
    if (!user) return;
    if (user.kyc_tier !== 2) {
      router.replace("/(auth)/verify-nin");
      return;
    }
    if (!user.rider_profile_id || !user.vehicle_class) {
      router.replace("/(auth)/rider-onboarding");
    }
  }, [user, router]);

  useEffect(() => {
    if (!isApproved && isOnline) {
      setIsOnline(false);
    }
  }, [isApproved, isOnline]);

  useEffect(() => {
    if (!vehicleClass) return;

    let mounted = true;
    let locationTimer: ReturnType<typeof setInterval> | null = null;
    let socketRef: Awaited<ReturnType<typeof getSocket>> | null = null;

    const onNewRequest = (payload: DeliveryRequest) => {
      if (!mounted) return;
      setRequests((prev) => [
        payload,
        ...prev.filter((r) => r.deliveryId !== payload.deliveryId),
      ]);
      setPendingBids((prev) => {
        if (!prev[payload.deliveryId]?.expired) return prev;
        const next = { ...prev };
        delete next[payload.deliveryId];
        return next;
      });
    };

    const onAssigned = (payload: { deliveryId: string }) => {
      if (!mounted) return;
      setPendingBids((prev) => {
        const next = { ...prev };
        delete next[payload.deliveryId];
        return next;
      });
      setRequests((prev) =>
        prev.filter((r) => r.deliveryId !== payload.deliveryId)
      );
      toast.success("Offer accepted", "Head to the pickup address to begin.");
      router.push({
        pathname: "/(rider)/active-trip/[id]",
        params: { id: payload.deliveryId },
      });
    };

    const onCancelled = (payload: {
      deliveryId: string;
      trackingCode?: string;
      reason?: string | null;
    }) => {
      if (!mounted) return;
      setRequests((prev) =>
        prev.filter((r) => r.deliveryId !== payload.deliveryId)
      );
      setPendingBids((prev) => {
        if (!prev[payload.deliveryId]) return prev;
        const next = { ...prev };
        delete next[payload.deliveryId];
        return next;
      });
      setExpandedId((prev) => (prev === payload.deliveryId ? null : prev));
      toast.warning(
        "Request cancelled",
        payload.trackingCode
          ? `Order ${payload.trackingCode} was cancelled by the sender.`
          : "The sender cancelled that delivery request."
      );
    };

    const syncSocket = async () => {
      const socket = await getSocket();
      if (!mounted) return;
      socketRef = socket;

      socket.emit("courier:status:toggle", {
        isOnline: isApproved && isOnline,
        cityCode,
      });

      socket.off("delivery:new_request", onNewRequest);
      socket.on("delivery:new_request", onNewRequest);

      socket.off("delivery:assigned", onAssigned);
      socket.on("delivery:assigned", onAssigned);

      socket.off("delivery:cancelled", onCancelled);
      socket.on("delivery:cancelled", onCancelled);

      if (isApproved && isOnline) {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (!mounted || status !== "granted") return;

        const emitGps = async () => {
          if (!mounted) return;
          try {
            const loc = await Location.getCurrentPositionAsync({
              accuracy: Location.Accuracy.Balanced,
            });
            if (!mounted) return;

            socket.emit("courier:location:update", {
              cityCode,
              lat: loc.coords.latitude,
              lng: loc.coords.longitude,
              vehicleClass,
              bikeType,
              fuelType,
            });
          } catch {
            // Ignore transient GPS read errors while polling
          }
        };

        void emitGps();
        if (mounted) {
          locationTimer = setInterval(() => void emitGps(), 4000);
        }
      }
    };

    void syncSocket();

    return () => {
      mounted = false;
      if (socketRef) {
        socketRef.off("delivery:new_request", onNewRequest);
        socketRef.off("delivery:assigned", onAssigned);
        socketRef.off("delivery:cancelled", onCancelled);
      }
      if (locationTimer) {
        clearInterval(locationTimer);
        locationTimer = null;
      }
    };
  }, [isApproved, isOnline, cityCode, vehicleClass, bikeType, fuelType, router]);

  const handleRefreshProfile = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await fetchMe();
    } finally {
      setIsRefreshing(false);
    }
  }, [fetchMe]);

  const markBidExpired = useCallback((deliveryId: string) => {
    setPendingBids((prev) => {
      const current = prev[deliveryId];
      if (!current || current.expired) return prev;
      return {
        ...prev,
        [deliveryId]: { ...current, expired: true },
      };
    });
  }, []);

  const handleDismissRequest = (deliveryId: string) => {
    setRequests((prev) => prev.filter((r) => r.deliveryId !== deliveryId));
    setPendingBids((prev) => {
      const next = { ...prev };
      delete next[deliveryId];
      return next;
    });
    if (expandedId === deliveryId) setExpandedId(null);
  };

  const handleToggleOnline = (next: boolean) => {
    if (next && !isApproved) {
      toast.warning(
        "Verification required",
        "Your courier documents are still under review."
      );
      return;
    }
    setIsOnline(next);
  };

  const handleSubmitBid = async (
    req: DeliveryRequest,
    offeredFee: number,
    etaMinutes: number
  ) => {
    if (
      !Number.isFinite(offeredFee) ||
      offeredFee < req.fairbandFloor ||
      offeredFee > req.fairbandCeiling
    ) {
      toast.warning(
        "Outside FairBand limit",
        `Enter an amount between ${formatNaira(req.fairbandFloor)} and ${formatNaira(req.fairbandCeiling)}.`
      );
      return;
    }

    setBiddingId(req.deliveryId);
    try {
      const res = await api.post(`/dispatch/deliveries/${req.deliveryId}/bids`, {
        offeredFee: Math.round(offeredFee),
        etaMinutes,
      });

      const returnedExpiresAt = res?.data?.data?.expires_at as string | undefined;
      const now = Date.now();
      const parsedExpiry = returnedExpiresAt
        ? Date.parse(returnedExpiresAt)
        : NaN;
      const expiresAtMs =
        Number.isFinite(parsedExpiry) && parsedExpiry > now
          ? parsedExpiry
          : now + FALLBACK_BID_TTL_MS;

      setExpandedId(null);
      setPendingBids((prev) => ({
        ...prev,
        [req.deliveryId]: {
          offeredFee: Math.round(offeredFee),
          etaMinutes,
          expiresAtMs,
          totalMs: Math.max(1000, expiresAtMs - now),
          expired: false,
        },
      }));
      toast.success(
        "Offer sent",
        `${formatNaira(offeredFee)} sent · waiting for sender.`
      );
    } catch (err: unknown) {
      toast.error(
        "Offer unavailable",
        extractErrorMessage(err, "Could not send offer.")
      );
    } finally {
      setBiddingId(null);
    }
  };

  const handleToggleCounter = (req: DeliveryRequest) => {
    if (expandedId === req.deliveryId) {
      setExpandedId(null);
      return;
    }
    setOfferDrafts((prev) => ({
      ...prev,
      [req.deliveryId]:
        prev[req.deliveryId] ?? String(Math.round(req.senderOfferFee)),
    }));
    setEtaDrafts((prev) => ({
      ...prev,
      [req.deliveryId]: prev[req.deliveryId] ?? defaultEta,
    }));
    setExpandedId(req.deliveryId);
  };

  const handleStepOffer = (req: DeliveryRequest, delta: number) => {
    const currentRaw = Number(
      offerDrafts[req.deliveryId] ?? req.senderOfferFee
    );
    const base = Number.isFinite(currentRaw) ? currentRaw : req.senderOfferFee;
    const clamped = Math.max(
      req.fairbandFloor,
      Math.min(req.fairbandCeiling, Math.round((base + delta) / 50) * 50)
    );
    setOfferDrafts((prev) => ({
      ...prev,
      [req.deliveryId]: String(clamped),
    }));
  };

  const handleSignOut = async () => {
    const result = await confirmAction({
      title: "Sign out?",
      message: isOnline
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

  const riderInitials = getInitials(user?.full_name, "C");
  const showAvatarImage =
    Boolean(user?.profile_photo_url) &&
    failedAvatarUrl !== user?.profile_photo_url;
  const vehicleSummary = formatCourierVehicleSummary({
    vehicleClass,
    bikeType,
    plateNumber,
    fleetTag,
  });
  const courierSubtitle = `${cityCode}${vehicleSummary ? ` · ${vehicleSummary}` : ""}`;
  const statusBadge: {
    label: string;
    tone: "emerald" | "amber" | "red";
  } = isOnline
    ? { label: "Online", tone: "emerald" }
    : isApproved
      ? { label: "Approved", tone: "emerald" }
      : kycStatus === "REJECTED"
        ? { label: "Action needed", tone: "red" }
        : { label: "In review", tone: "amber" };

  return (
    <SafeAreaView className="flex-1 bg-surface">
      <StatusBar barStyle="dark-content" />
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        className="px-6 pt-4"
        contentContainerStyle={{ paddingBottom: 36 }}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => void handleRefreshProfile()}
            tintColor="#059669"
            colors={["#059669"]}
          />
        }
      >
        {/* Top Row */}
        <View className="flex-row items-center justify-between mb-6">
          <View className="flex-1 pr-3 min-w-0">
            <Text
              numberOfLines={1}
              className="font-sans text-xs text-slate-secondary"
            >
              {user?.full_name ?? "Rider"} · {courierSubtitle}
            </Text>
            <Text className="font-bold text-2xl tracking-tight text-obsidian">
              Available jobs
            </Text>
          </View>
          <Pressable
            onPress={() => setAccountMenuOpen(true)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Open courier account menu"
            style={styles.accountPill}
            className="active:opacity-80"
          >
            {showAvatarImage && user?.profile_photo_url ? (
              <Image
                source={{ uri: user.profile_photo_url }}
                style={styles.accountPillAvatarImage}
                onError={() =>
                  setFailedAvatarUrl(user.profile_photo_url ?? null)
                }
              />
            ) : (
              <View style={styles.accountPillAvatar}>
                <Text className="font-bold text-[12px] text-white tracking-tight">
                  {riderInitials}
                </Text>
              </View>
            )}
            <ChevronDown size={14} color="#475569" strokeWidth={2.2} />
          </Pressable>
        </View>

        {/* KYC Review Gate Banner */}
        {!isApproved ? (
          <View className="p-4 rounded-2xl border border-amber-200 bg-amber-50 mb-5 gap-3">
            <View className="flex-row items-start gap-3">
              <ShieldAlert size={18} color="#B45309" strokeWidth={2} />
              <View className="flex-1">
                <Text className="font-semibold text-sm text-obsidian">
                  {kycStatus === "REJECTED"
                    ? "Courier verification needs attention"
                    : "Account under review"}
                </Text>
                <Text className="font-sans text-xs text-slate-secondary mt-1 leading-5">
                  {kycStatus === "REJECTED"
                    ? "Contact Senddly Support or re-submit your documents to start receiving jobs."
                    : isBicycle
                      ? "Your NIN, guarantor, and bicycle details are being reviewed. You can go online once approved."
                      : "Your NIN, guarantor, and vehicle details are being reviewed. You can go online once approved."}
                </Text>
              </View>
            </View>
            <Pressable
              onPress={() => void handleRefreshProfile()}
              className="self-start flex-row items-center gap-1.5 px-3 py-2 rounded-lg bg-surface border border-surface-border"
            >
              <RefreshCw size={12} color="#0B0F19" strokeWidth={2.2} />
              <Text className="font-semibold text-xs text-obsidian">
                Check status
              </Text>
            </Pressable>
          </View>
        ) : null}

        {/* Online Toggle Card */}
        <View
          className={`flex-row items-center justify-between p-4 rounded-2xl border border-surface-border bg-surface-subtle mb-6 ${
            !isApproved ? "opacity-60" : ""
          }`}
        >
          <View className="flex-1 pr-4">
            <Text className="font-semibold text-base text-obsidian">
              {isOnline ? "You're online" : "You're offline"}
            </Text>
            <Text className="font-sans text-xs text-slate-secondary mt-0.5">
              {!isApproved
                ? "Approval required before going online"
                : isOnline
                  ? isBicycle
                    ? `Receiving short intra-city jobs (up to ${bicycleRangeKm} km)`
                    : "Receiving delivery requests near you"
                  : "Go online to start seeing jobs"}
            </Text>
          </View>
          <Switch
            value={isOnline}
            disabled={!isApproved}
            onValueChange={handleToggleOnline}
            trackColor={{ false: "#CBD5E1", true: "#059669" }}
            thumbColor="#FFFFFF"
          />
        </View>

        {/* Job Feed */}
        {requests.length === 0 ? (
          <View className="rounded-2xl border border-surface-border bg-surface-subtle p-8 items-center">
            <Navigation size={20} color="#64748B" strokeWidth={1.8} />
            <Text className="font-semibold text-sm text-obsidian mt-3">
              {!isApproved
                ? "Verification pending"
                : isOnline
                  ? "Waiting for nearby requests"
                  : "Switch online for jobs"}
            </Text>
            <Text className="font-sans text-xs text-slate-secondary text-center mt-1 leading-5">
              {!isApproved
                ? "Once approved, pull down to refresh and switch online."
                : isBicycle
                  ? `Eligible non-fragile trips up to ${bicycleRangeKm} km near you will appear here instantly.`
                  : "New delivery requests around your location will appear here instantly."}
            </Text>
          </View>
        ) : (
          <View className="gap-4">
            {requests.map((req) => {
              const pending = pendingBids[req.deliveryId];
              const isExpanded = expandedId === req.deliveryId;
              const draftText =
                offerDrafts[req.deliveryId] ??
                String(Math.round(req.senderOfferFee));
              const draftNum = Number(draftText);
              const draftEta = etaDrafts[req.deliveryId] ?? defaultEta;
              const draftValid =
                draftText.trim() !== "" &&
                Number.isFinite(draftNum) &&
                draftNum >= req.fairbandFloor &&
                draftNum <= req.fairbandCeiling;
              const draftDelta = draftValid
                ? Math.round(draftNum - req.senderOfferFee)
                : 0;
              const increaseChips = buildIncreaseChips(
                req.senderOfferFee,
                req.fairbandCeiling
              );
              const canAdjust = req.fairbandCeiling > req.fairbandFloor;

              return (
                <View
                  key={req.deliveryId}
                  className="p-4 rounded-2xl border border-surface-border bg-surface"
                  style={styles.cardShadow}
                >
                  <View className="flex-row items-start justify-between mb-3">
                    <View className="flex-1 pr-3">
                      <View className="flex-row items-center gap-2 flex-wrap">
                        <Text className="font-medium text-xs text-slate-secondary">
                          {req.trackingCode} · {req.distanceKm} km
                        </Text>
                        <View className="px-2 py-0.5 rounded-full bg-surface-subtle border border-surface-border">
                          <Text className="font-semibold text-[10px] text-obsidian-soft">
                            {req.deliveryMode === "SMART_BATCH"
                              ? "BATCH"
                              : "EXPRESS"}
                          </Text>
                        </View>
                        {req.isPod ? (
                          <View className="px-2 py-0.5 rounded-full bg-emerald-light">
                            <Text className="font-semibold text-[10px] text-emerald-dark">
                              POD
                            </Text>
                          </View>
                        ) : null}
                      </View>
                      <Text className="font-sans text-[11px] text-slate-secondary mt-1">
                        Fair limit: {formatNaira(req.fairbandFloor)} –{" "}
                        {formatNaira(req.fairbandCeiling)}
                      </Text>
                    </View>
                    <View className="items-end">
                      <Text className="font-sans text-[10px] text-slate-secondary">
                        Sender offer
                      </Text>
                      <Text className="font-bold text-xl text-obsidian">
                        {formatNaira(req.senderOfferFee)}
                      </Text>
                    </View>
                  </View>

                  <View className="gap-2 mb-4 py-2.5 px-3 rounded-xl bg-surface-subtle border border-surface-border">
                    <View className="flex-row items-center gap-2">
                      <MapPin size={14} color="#059669" />
                      <Text
                        numberOfLines={1}
                        className="font-medium text-sm text-obsidian flex-1"
                      >
                        {req.pickupAddress}
                      </Text>
                    </View>
                    <View className="flex-row items-center gap-2">
                      <MapPin size={14} color="#0B0F19" />
                      <Text
                        numberOfLines={1}
                        className="font-sans text-sm text-slate-secondary flex-1"
                      >
                        {req.dropoffAddress}
                      </Text>
                    </View>
                  </View>

                  {pending && !pending.expired ? (
                    <View className="p-3.5 rounded-xl bg-emerald-light/60 border border-emerald-brand/25">
                      <View className="flex-row items-center justify-between mb-2">
                        <Text className="font-semibold text-sm text-obsidian">
                          Sent {formatNaira(pending.offeredFee)}
                        </Text>
                        <Text className="font-medium text-xs text-emerald-dark">
                          ETA {pending.etaMinutes} min
                        </Text>
                      </View>
                      <CountdownProgressBar
                        expiresAtMs={pending.expiresAtMs}
                        totalMs={pending.totalMs}
                        onExpire={() => markBidExpired(req.deliveryId)}
                      />
                    </View>
                  ) : pending && pending.expired ? (
                    <View className="gap-2.5">
                      <View className="flex-row items-center justify-between px-3 py-2.5 rounded-xl bg-surface-subtle border border-surface-border">
                        <Text className="font-medium text-xs text-slate-secondary">
                          Your {formatNaira(pending.offeredFee)} offer expired.
                        </Text>
                        <Pressable
                          onPress={() => handleDismissRequest(req.deliveryId)}
                          hitSlop={8}
                        >
                          <X size={15} color="#64748B" />
                        </Pressable>
                      </View>
                      <Button
                        label="Send new offer"
                        onPress={() => {
                          setPendingBids((prev) => {
                            const next = { ...prev };
                            delete next[req.deliveryId];
                            return next;
                          });
                          setOfferDrafts((prev) => ({
                            ...prev,
                            [req.deliveryId]: String(pending.offeredFee),
                          }));
                          setEtaDrafts((prev) => ({
                            ...prev,
                            [req.deliveryId]: pending.etaMinutes,
                          }));
                          setExpandedId(req.deliveryId);
                        }}
                        className="h-11 rounded-xl"
                      />
                    </View>
                  ) : (
                    <>
                      <View className="flex-row gap-2.5">
                        <View className="flex-1">
                          <Button
                            label={`Accept ${formatNaira(req.senderOfferFee)}`}
                            loading={biddingId === req.deliveryId && !isExpanded}
                            disabled={biddingId === req.deliveryId}
                            onPress={() =>
                              handleSubmitBid(
                                req,
                                req.senderOfferFee,
                                etaDrafts[req.deliveryId] ?? defaultEta
                              )
                            }
                            className="h-12 rounded-xl"
                          />
                        </View>
                        {canAdjust ? (
                          <Pressable
                            onPress={() => handleToggleCounter(req)}
                            disabled={biddingId === req.deliveryId}
                            className={`h-12 px-4 rounded-xl border flex-row items-center justify-center gap-1.5 ${
                              isExpanded
                                ? "bg-obsidian border-obsidian"
                                : "bg-surface-subtle border-surface-border"
                            }`}
                          >
                            {isExpanded ? (
                              <X size={15} color="#FFFFFF" />
                            ) : (
                              <SlidersHorizontal size={15} color="#0B0F19" />
                            )}
                            <Text
                              className={`font-semibold text-sm ${
                                isExpanded ? "text-white" : "text-obsidian"
                              }`}
                            >
                              {isExpanded ? "Close" : "Counter"}
                            </Text>
                          </Pressable>
                        ) : null}
                      </View>

                      {isExpanded ? (
                        <View className="mt-3 pt-3.5 border-t border-surface-border gap-3">
                          {increaseChips.length > 0 ? (
                            <View className="flex-row flex-wrap gap-2">
                              {increaseChips.map((chip) => {
                                const active =
                                  Math.round(draftNum) === Math.round(chip.value);
                                return (
                                  <Pressable
                                    key={chip.label}
                                    onPress={() =>
                                      setOfferDrafts((prev) => ({
                                        ...prev,
                                        [req.deliveryId]: String(
                                          Math.round(chip.value)
                                        ),
                                      }))
                                    }
                                    className={`px-3 py-1.5 rounded-full border ${
                                      active
                                        ? "bg-emerald-brand border-emerald-brand"
                                        : "bg-emerald-light border-emerald-brand/25"
                                    }`}
                                  >
                                    <Text
                                      className={`font-semibold text-xs ${
                                        active
                                          ? "text-white"
                                          : "text-emerald-dark"
                                      }`}
                                    >
                                      {chip.label}
                                      {chip.label === "Max"
                                        ? ` (${formatNaira(chip.value)})`
                                        : ""}
                                    </Text>
                                  </Pressable>
                                );
                              })}
                            </View>
                          ) : (
                            <Text className="font-sans text-xs text-slate-secondary">
                              Sender offer is already at the max FairBand limit (
                              {formatNaira(req.fairbandCeiling)}).
                            </Text>
                          )}

                          <View className="flex-row items-center gap-2">
                            <Pressable
                              onPress={() => handleStepOffer(req, -50)}
                              disabled={
                                Number.isFinite(draftNum) &&
                                draftNum <= req.fairbandFloor
                              }
                              className="w-11 h-11 rounded-xl border border-surface-border bg-surface-subtle items-center justify-center"
                            >
                              <Minus size={16} color="#0B0F19" />
                            </Pressable>

                            <View
                              className={`flex-1 h-11 rounded-xl border px-3 flex-row items-center bg-surface ${
                                draftValid
                                  ? "border-surface-border"
                                  : "border-red-500"
                              }`}
                            >
                              <Text className="font-bold text-base text-slate-secondary mr-1">
                                ₦
                              </Text>
                              <TextInput
                                value={draftText}
                                onChangeText={(val) =>
                                  setOfferDrafts((prev) => ({
                                    ...prev,
                                    [req.deliveryId]: val.replace(/\D/g, ""),
                                  }))
                                }
                                keyboardType="number-pad"
                                className="flex-1 font-bold text-base text-obsidian p-0"
                                placeholder={String(
                                  Math.round(req.senderOfferFee)
                                )}
                                placeholderTextColor="#94A3B8"
                              />
                            </View>

                            <Pressable
                              onPress={() => handleStepOffer(req, 50)}
                              disabled={
                                Number.isFinite(draftNum) &&
                                draftNum >= req.fairbandCeiling
                              }
                              className="w-11 h-11 rounded-xl border border-surface-border bg-surface-subtle items-center justify-center"
                            >
                              <Plus size={16} color="#0B0F19" />
                            </Pressable>
                          </View>

                          {!draftValid ? (
                            <Text className="font-medium text-xs text-red-600 -mt-1.5">
                              Stay within {formatNaira(req.fairbandFloor)} –{" "}
                              {formatNaira(req.fairbandCeiling)}
                            </Text>
                          ) : null}

                          <View className="flex-row items-center justify-between">
                            <Text className="font-medium text-xs text-slate-secondary">
                              Pickup ETA
                            </Text>
                            <View className="flex-row gap-1.5">
                              {etaOptions.map((mins) => {
                                const active = draftEta === mins;
                                return (
                                  <Pressable
                                    key={mins}
                                    onPress={() =>
                                      setEtaDrafts((prev) => ({
                                        ...prev,
                                        [req.deliveryId]: mins,
                                      }))
                                    }
                                    className={`px-2.5 py-1 rounded-lg border ${
                                      active
                                        ? "bg-obsidian border-obsidian"
                                        : "bg-surface-subtle border-surface-border"
                                    }`}
                                  >
                                    <Text
                                      className={`font-semibold text-xs ${
                                        active
                                          ? "text-white"
                                          : "text-obsidian-soft"
                                      }`}
                                    >
                                      {mins}m
                                    </Text>
                                  </Pressable>
                                );
                              })}
                            </View>
                          </View>

                          <Button
                            label={
                              !draftValid
                                ? "Enter valid offer"
                                : draftDelta > 0
                                  ? `Send counter · ${formatNaira(draftNum)} (+${formatNaira(draftDelta)})`
                                  : draftDelta < 0
                                    ? `Send offer · ${formatNaira(draftNum)} (−${formatNaira(Math.abs(draftDelta))})`
                                    : `Accept ${formatNaira(draftNum)}`
                            }
                            loading={biddingId === req.deliveryId}
                            disabled={!draftValid || biddingId === req.deliveryId}
                            onPress={() =>
                              handleSubmitBid(req, draftNum, draftEta)
                            }
                            className="h-12 rounded-xl"
                          />
                        </View>
                      ) : null}
                    </>
                  )}
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>

      <AccountMenuSheet
        visible={accountMenuOpen}
        onClose={() => setAccountMenuOpen(false)}
        onOpenSettings={() => router.push("/(rider)/settings")}
        onOpenVerifyIdentity={() => router.push("/(auth)/verify-nin")}
        onSignOut={() => void handleSignOut()}
        subtitleExtra={courierSubtitle}
        statusBadge={statusBadge}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  accountPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 40,
    paddingLeft: 4,
    paddingRight: 10,
    borderRadius: 999,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    shadowColor: "#0B0F19",
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  accountPillAvatar: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: "#0B0F19",
    alignItems: "center",
    justifyContent: "center",
  },
  accountPillAvatarImage: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: "#E2E8F0",
  },
  cardShadow: {
    elevation: 2,
    shadowColor: "#0B0F19",
    shadowOpacity: 0.05,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
  },
  progressTrack: {
    width: "100%",
    height: 5,
    borderRadius: 999,
    backgroundColor: "#E2E8F0",
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    borderRadius: 999,
  },
});