import { useCallback, useEffect, useRef, useState } from "react";
import {
  type AccessibilityActionEvent,
  Animated,
  Easing,
  Image,
  type LayoutChangeEvent,
  PanResponder,
  Pressable,
  RefreshControl,
  ActivityIndicator,
  ScrollView,
  type ScrollViewInstance,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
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
import {
  buzzForNewOffer,
  cancelOfferBuzz,
  resetOfferBuzzCache,
} from "@/lib/offer-buzz";
import { useAuthStore } from "@/store/auth.store";
import { usePendingNotificationStore } from "@/store/pending-notification.store";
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

const FALLBACK_BID_TTL_MS = 15_000;
const OFFER_STEP_NGN = 50;
const SLIDER_THUMB_SIZE = 26;
const SLIDER_THUMB_RADIUS = SLIDER_THUMB_SIZE / 2;
const SLIDER_RAIL_HEIGHT = 6;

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

function clampOffer(value: number, min: number, max: number): number {
  const safeMin = Math.round(min);
  const safeMax = Math.round(max);
  if (safeMax <= safeMin) return safeMin;
  return Math.max(safeMin, Math.min(safeMax, Math.round(value)));
}

function snapOffer(
  raw: number,
  min: number,
  max: number,
  step = OFFER_STEP_NGN
): number {
  const safeMin = Math.round(min);
  const safeMax = Math.round(max);
  if (safeMax <= safeMin) return safeMin;
  if (raw <= safeMin) return safeMin;
  if (raw >= safeMax) return safeMax;
  const snapped = Math.round(raw / step) * step;
  return Math.max(safeMin, Math.min(safeMax, snapped));
}

function stepOffer(
  current: number,
  direction: -1 | 1,
  min: number,
  max: number,
  step = OFFER_STEP_NGN
): number {
  const safeMin = Math.round(min);
  const safeMax = Math.round(max);
  if (safeMax <= safeMin) return safeMin;
  const candidate =
    direction > 0
      ? Math.floor(current / step) * step + step
      : Math.ceil(current / step) * step - step;
  return Math.max(safeMin, Math.min(safeMax, candidate));
}

function CounterOfferSlider({
  min,
  max,
  value,
  senderOffer,
  step = OFFER_STEP_NGN,
  disabled = false,
  onChange,
  onDragStateChange,
}: {
  min: number;
  max: number;
  value: number;
  senderOffer: number;
  step?: number;
  disabled?: boolean;
  onChange: (nextValue: number) => void;
  onDragStateChange?: (dragging: boolean) => void;
}) {
  const safeMin = Math.round(min);
  const safeMax = Math.round(max);
  const span = Math.max(0, safeMax - safeMin);
  const clampedValue = clampOffer(value, safeMin, safeMax);
  const ratio = span > 0 ? (clampedValue - safeMin) / span : 0;

  const [trackWidth, setTrackWidth] = useState(0);
  const thumbScale = useRef(new Animated.Value(1)).current;
  const trackWidthRef = useRef(0);
  const dragStartRatioRef = useRef(ratio);
  const lastEmittedRef = useRef(clampedValue);
  const isDraggingRef = useRef(false);

  const stateRef = useRef({
    safeMin,
    safeMax,
    span,
    step,
    disabled,
    onChange,
    onDragStateChange,
  });
  stateRef.current = {
    safeMin,
    safeMax,
    span,
    step,
    disabled,
    onChange,
    onDragStateChange,
  };

  useEffect(() => {
    lastEmittedRef.current = clampedValue;
  }, [clampedValue]);

  useEffect(() => {
    return () => {
      if (isDraggingRef.current) {
        isDraggingRef.current = false;
        stateRef.current.onDragStateChange?.(false);
      }
    };
  }, []);

  const emitFromRatio = useCallback((nextRatio: number) => {
    const {
      safeMin: minVal,
      safeMax: maxVal,
      span: valSpan,
      step: valStep,
      onChange: handleChange,
    } = stateRef.current;
    if (valSpan <= 0) return;
    const bounded = Math.max(0, Math.min(1, nextRatio));
    const snapped = snapOffer(minVal + bounded * valSpan, minVal, maxVal, valStep);
    if (snapped !== lastEmittedRef.current) {
      lastEmittedRef.current = snapped;
      handleChange(snapped);
    }
  }, []);

  const setDragging = useCallback(
    (active: boolean) => {
      if (isDraggingRef.current !== active) {
        isDraggingRef.current = active;
        stateRef.current.onDragStateChange?.(active);
      }
      Animated.spring(thumbScale, {
        toValue: active ? 1.14 : 1,
        useNativeDriver: true,
        speed: 32,
        bounciness: 4,
      }).start();
    },
    [thumbScale]
  );

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () =>
        !stateRef.current.disabled && stateRef.current.span > 0,
      onStartShouldSetPanResponderCapture: () =>
        !stateRef.current.disabled && stateRef.current.span > 0,
      onMoveShouldSetPanResponder: () =>
        !stateRef.current.disabled && stateRef.current.span > 0,
      onMoveShouldSetPanResponderCapture: (_, gs) =>
        !stateRef.current.disabled &&
        stateRef.current.span > 0 &&
        Math.abs(gs.dx) >= Math.abs(gs.dy) * 0.6,
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
      onPanResponderGrant: (evt) => {
        const usable = Math.max(0, trackWidthRef.current - SLIDER_THUMB_SIZE);
        if (usable <= 0) return;
        const startRatio = Math.max(
          0,
          Math.min(1, (evt.nativeEvent.locationX - SLIDER_THUMB_RADIUS) / usable)
        );
        dragStartRatioRef.current = startRatio;
        setDragging(true);
        emitFromRatio(startRatio);
      },
      onPanResponderMove: (_, gs) => {
        const usable = Math.max(0, trackWidthRef.current - SLIDER_THUMB_SIZE);
        if (usable <= 0) return;
        emitFromRatio(dragStartRatioRef.current + gs.dx / usable);
      },
      onPanResponderRelease: () => {
        setDragging(false);
      },
      onPanResponderTerminate: () => {
        setDragging(false);
      },
    })
  ).current;

  const handleTrackLayout = (event: LayoutChangeEvent) => {
    const width = event.nativeEvent.layout.width;
    trackWidthRef.current = width;
    if (width !== trackWidth) {
      setTrackWidth(width);
    }
  };

  const handleStep = (direction: -1 | 1) => {
    if (disabled || span <= 0) return;
    const next = stepOffer(clampedValue, direction, safeMin, safeMax, step);
    if (next !== clampedValue) {
      lastEmittedRef.current = next;
      onChange(next);
    }
  };

  const handleAccessibilityAction = (event: AccessibilityActionEvent) => {
    if (event.nativeEvent.actionName === "increment") {
      handleStep(1);
    } else if (event.nativeEvent.actionName === "decrement") {
      handleStep(-1);
    }
  };

  const usableWidth = Math.max(0, trackWidth - SLIDER_THUMB_SIZE);
  const fillWidth = usableWidth * ratio;
  const thumbLeft = usableWidth * ratio;
  const showAnchorTick =
    span > 0 && senderOffer > safeMin && senderOffer < safeMax;
  const anchorRatio = showAnchorTick ? (senderOffer - safeMin) / span : 0;
  const anchorLeft = SLIDER_THUMB_RADIUS + usableWidth * anchorRatio - 1;
  const atMin = disabled || clampedValue <= safeMin;
  const atMax = disabled || clampedValue >= safeMax;

  return (
    <View>
      <View style={styles.sliderRow}>
        <Pressable
          onPress={() => handleStep(-1)}
          disabled={atMin}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={`Decrease offer by ${formatNaira(step)}`}
          style={({ pressed }) => [
            styles.stepBtn,
            atMin && styles.stepBtnDisabled,
            pressed && !atMin && styles.stepBtnPressed,
          ]}
        >
          <Minus size={17} color={atMin ? "#94A3B8" : "#0B0F19"} strokeWidth={2.3} />
        </Pressable>

        <View
          style={styles.trackTouchArea}
          onLayout={handleTrackLayout}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel="Counter offer amount"
          accessibilityValue={{
            min: safeMin,
            max: safeMax,
            now: clampedValue,
            text: formatNaira(clampedValue),
          }}
          accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
          onAccessibilityAction={handleAccessibilityAction}
          {...panResponder.panHandlers}
        >
          <View pointerEvents="none" style={styles.railBase} />
          {trackWidth > 0 ? (
            <>
              <View
                pointerEvents="none"
                style={[styles.railFill, { width: fillWidth }]}
              />
              {showAnchorTick ? (
                <View
                  pointerEvents="none"
                  style={[styles.anchorTick, { left: anchorLeft }]}
                />
              ) : null}
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.sliderThumb,
                  {
                    left: thumbLeft,
                    transform: [{ scale: thumbScale }],
                  },
                ]}
              />
            </>
          ) : null}
        </View>

        <Pressable
          onPress={() => handleStep(1)}
          disabled={atMax}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={`Increase offer by ${formatNaira(step)}`}
          style={({ pressed }) => [
            styles.stepBtn,
            atMax && styles.stepBtnDisabled,
            pressed && !atMax && styles.stepBtnPressed,
          ]}
        >
          <Plus size={17} color={atMax ? "#94A3B8" : "#0B0F19"} strokeWidth={2.3} />
        </Pressable>
      </View>

      <View style={styles.sliderBoundsRow}>
        <Text style={styles.sliderBoundText}>{formatNaira(safeMin)}</Text>
        {showAnchorTick ? (
          <Text style={styles.sliderAnchorLabel}>
            Offer {formatNaira(senderOffer)}
          </Text>
        ) : null}
        <Text style={styles.sliderBoundText}>{formatNaira(safeMax)}</Text>
      </View>
    </View>
  );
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
  const { deliveryId: routeDeliveryIdParam } = useLocalSearchParams<{
    deliveryId?: string | string[];
  }>();
  const routeDeliveryId = Array.isArray(routeDeliveryIdParam)
    ? routeDeliveryIdParam[0]
    : routeDeliveryIdParam;
  const pendingRequestDeliveryId = usePendingNotificationStore(
    (s) => s.pendingRequestDeliveryId
  );
  const pendingRequestNonce = usePendingNotificationStore(
    (s) => s.pendingRequestNonce
  );
  const clearPendingRequestDeliveryId = usePendingNotificationStore(
    (s) => s.clearPendingRequestDeliveryId
  );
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
  const defaultEta = isBicycle ? 15 : 10;

  const kycStatus = String(user?.rider_kyc_status ?? "PENDING").toUpperCase();
  const isApproved = kycStatus === "APPROVED" && Boolean(vehicleClass);

  const [isOnline, setIsOnline] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSliding, setIsSliding] = useState(false);
  const [requests, setRequests] = useState<DeliveryRequest[]>([]);
  const [biddingId, setBiddingId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [offerDrafts, setOfferDrafts] = useState<Record<string, number>>({});
  const [pendingBids, setPendingBids] = useState<Record<string, PendingBidState>>({});

  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [failedAvatarUrl, setFailedAvatarUrl] = useState<string | null>(null);
  const navigatedDeliveryIdsRef = useRef<Set<string>>(new Set());
  const [focusedDeliveryId, setFocusedDeliveryId] = useState<string | null>(null);
  const [isLoadingTargetRequest, setIsLoadingTargetRequest] = useState(false);
  const scrollViewRef = useRef<ScrollViewInstance>(null);
  const mountedRef = useRef(true);
  const lastHandledNonceRef = useRef(0);
  const lastHandledDeliveryIdRef = useRef<string | null>(null);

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
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!isApproved) return;

    let targetDeliveryId: string | null = null;
    if (pendingRequestDeliveryId && pendingRequestNonce !== lastHandledNonceRef.current) {
      targetDeliveryId = pendingRequestDeliveryId;
      lastHandledNonceRef.current = pendingRequestNonce;
      lastHandledDeliveryIdRef.current = targetDeliveryId;
      clearPendingRequestDeliveryId(targetDeliveryId);
      if (routeDeliveryId) {
        router.setParams({ deliveryId: undefined } as never);
      }
    } else if (
      !pendingRequestDeliveryId &&
      routeDeliveryId &&
      routeDeliveryId !== lastHandledDeliveryIdRef.current
    ) {
      targetDeliveryId = routeDeliveryId;
      lastHandledDeliveryIdRef.current = targetDeliveryId;
      router.setParams({ deliveryId: undefined } as never);
    }

    if (!targetDeliveryId) return;

    setFocusedDeliveryId(targetDeliveryId);
    setIsLoadingTargetRequest(true);
    scrollViewRef.current?.scrollTo({ y: 0, animated: true });

    void (async () => {
      try {
        const res = await api.get(`/dispatch/deliveries/${targetDeliveryId}/request`);
        if (!mountedRef.current) return;
        const raw = (
          res as { data?: { data?: DeliveryRequest } | DeliveryRequest }
        )?.data;
        const candidate =
          raw && typeof raw === "object" && "data" in raw
            ? raw.data
            : (raw as DeliveryRequest | undefined);

        if (!candidate?.deliveryId) {
          toast.info(
            "Request no longer available",
            "This delivery may have been taken or cancelled."
          );
          return;
        }

        setRequests((prev) => [
          candidate,
          ...prev.filter((r) => r.deliveryId !== candidate.deliveryId),
        ]);
        scrollViewRef.current?.scrollTo({ y: 0, animated: true });
      } catch (err: unknown) {
        if (!mountedRef.current) return;
        const status = (err as { response?: { status?: number } })?.response?.status;
        if (status === 404 || status === 409 || status === 410) {
          toast.info(
            "Request no longer available",
            extractErrorMessage(err, "This delivery was already taken or cancelled.")
          );
        } else {
          toast.error(
            "Could not load request",
            extractErrorMessage(err, "Check your connection and try again.")
          );
        }
      } finally {
        if (mountedRef.current) {
          setIsLoadingTargetRequest(false);
        }
      }
    })();
  }, [
    isApproved,
    pendingRequestDeliveryId,
    pendingRequestNonce,
    routeDeliveryId,
    clearPendingRequestDeliveryId,
    router,
  ]);

  useEffect(() => {
    if (!vehicleClass) return;

    let mounted = true;
    let locationTimer: ReturnType<typeof setInterval> | null = null;
    let socketRef: Awaited<ReturnType<typeof getSocket>> | null = null;

    const onNewRequest = (payload: DeliveryRequest) => {
      if (!mounted) return;
      buzzForNewOffer(payload.deliveryId, { enabled: isApproved && isOnline });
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
      cancelOfferBuzz();
      setIsSliding(false);
      setPendingBids((prev) => {
        const next = { ...prev };
        delete next[payload.deliveryId];
        return next;
      });
      setRequests((prev) =>
        prev.filter((r) => r.deliveryId !== payload.deliveryId)
      );
      setExpandedId((prev) => (prev === payload.deliveryId ? null : prev));
      if (navigatedDeliveryIdsRef.current.has(payload.deliveryId)) return;
      navigatedDeliveryIdsRef.current.add(payload.deliveryId);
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
      setIsSliding(false);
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

    const onClosed = (payload: {
      deliveryId: string;
      trackingCode?: string;
      reason?: "ASSIGNED_TO_OTHER" | "BID_REJECTED" | "CANCELLED";
    }) => {
      if (!mounted) return;
      cancelOfferBuzz();
      setIsSliding(false);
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
      if (payload.reason !== "CANCELLED") {
        toast.info(
          "Order no longer available",
          payload.trackingCode
            ? `Order ${payload.trackingCode} was accepted by another rider.`
            : "Another rider accepted that delivery."
        );
      }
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

      socket.off("delivery:closed", onClosed);
      socket.on("delivery:closed", onClosed);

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
        socketRef.off("delivery:closed", onClosed);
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
    setIsSliding(false);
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
    if (!next) {
      cancelOfferBuzz();
    }
    setIsOnline(next);
  };

  const handleAcceptInitialOffer = async (req: DeliveryRequest) => {
    setBiddingId(req.deliveryId);
    try {
      await api.post(`/dispatch/deliveries/${req.deliveryId}/accept`);
      cancelOfferBuzz();
      setIsSliding(false);
      setExpandedId(null);
      setPendingBids((prev) => {
        if (!prev[req.deliveryId]) return prev;
        const next = { ...prev };
        delete next[req.deliveryId];
        return next;
      });
      setRequests((prev) =>
        prev.filter((r) => r.deliveryId !== req.deliveryId)
      );
      if (!navigatedDeliveryIdsRef.current.has(req.deliveryId)) {
        navigatedDeliveryIdsRef.current.add(req.deliveryId);
        toast.success("Offer accepted", "Head to the pickup address to begin.");
        router.push({
          pathname: "/(rider)/active-trip/[id]",
          params: { id: req.deliveryId },
        });
      }
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } })?.response?.status;
      if (status === 409) {
        setRequests((prev) =>
          prev.filter((r) => r.deliveryId !== req.deliveryId)
        );
        setPendingBids((prev) => {
          const next = { ...prev };
          delete next[req.deliveryId];
          return next;
        });
        setExpandedId((prev) => (prev === req.deliveryId ? null : prev));
      }
      toast.error(
        "Order unavailable",
        extractErrorMessage(err, "This delivery could not be accepted.")
      );
    } finally {
      setBiddingId(null);
    }
  };

  const handleSubmitBid = async (
    req: DeliveryRequest,
    offeredFee: number,
    etaMinutes = defaultEta
  ) => {
    const roundedOffer = clampOffer(
      offeredFee,
      req.fairbandFloor,
      req.fairbandCeiling
    );
    if (!Number.isFinite(offeredFee)) {
      toast.warning(
        "Outside FairBand limit",
        `Choose an amount between ${formatNaira(req.fairbandFloor)} and ${formatNaira(req.fairbandCeiling)}.`
      );
      return;
    }

    setBiddingId(req.deliveryId);
    try {
      const res = await api.post(`/dispatch/deliveries/${req.deliveryId}/bids`, {
        offeredFee: roundedOffer,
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

      setIsSliding(false);
      setExpandedId(null);
      setPendingBids((prev) => ({
        ...prev,
        [req.deliveryId]: {
          offeredFee: roundedOffer,
          etaMinutes,
          expiresAtMs,
          totalMs: Math.max(1000, expiresAtMs - now),
          expired: false,
        },
      }));
      toast.success(
        "Offer sent",
        `${formatNaira(roundedOffer)} sent · waiting for sender.`
      );
    } catch (err: unknown) {
      const res = (
        err as {
          response?: {
            status?: number;
            data?: { code?: string; error?: { code?: string } };
          };
        }
      )?.response;
      const status = res?.status;
      const code = res?.data?.code || res?.data?.error?.code;
      if (status === 409 && (code === "BIDDING_CLOSED" || code === "ALREADY_ASSIGNED")) {
        setRequests((prev) =>
          prev.filter((r) => r.deliveryId !== req.deliveryId)
        );
        setExpandedId((prev) => (prev === req.deliveryId ? null : prev));
      }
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
      setIsSliding(false);
      setExpandedId(null);
      return;
    }
    setOfferDrafts((prev) => ({
      ...prev,
      [req.deliveryId]: clampOffer(
        prev[req.deliveryId] ?? req.senderOfferFee,
        req.fairbandFloor,
        req.fairbandCeiling
      ),
    }));
    setExpandedId(req.deliveryId);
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

    resetOfferBuzzCache();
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
        ref={scrollViewRef}
        scrollEnabled={!isSliding}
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
        {requests.length === 0 && isLoadingTargetRequest ? (
          <View className="rounded-2xl border border-surface-border bg-surface-subtle p-8 items-center">
            <ActivityIndicator size="small" color="#059669" />
            <Text className="font-semibold text-sm text-obsidian mt-3">
              Loading delivery request...
            </Text>
            <Text className="font-sans text-xs text-slate-secondary text-center mt-1 leading-5">
              Checking if this order is still available for offers.
            </Text>
          </View>
        ) : requests.length === 0 ? (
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
              const canAdjust = req.fairbandCeiling > req.fairbandFloor;
              const draftOffer = clampOffer(
                offerDrafts[req.deliveryId] ?? req.senderOfferFee,
                req.fairbandFloor,
                req.fairbandCeiling
              );
              const draftDelta = Math.round(draftOffer - req.senderOfferFee);
              const isFocused = focusedDeliveryId === req.deliveryId;

              return (
                <View
                  key={req.deliveryId}
                  className="p-4 rounded-2xl border border-surface-border bg-surface"
                  style={isFocused ? [styles.cardShadow, styles.focusedCard] : styles.cardShadow}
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
                        {isFocused ? (
                          <View className="px-2 py-0.5 rounded-full bg-emerald-light">
                            <Text className="font-semibold text-[10px] text-emerald-dark">
                              FROM ALERT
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
                      <Text
                        style={styles.tabularText}
                        className="font-bold text-xl text-obsidian"
                      >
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
                        <Text
                          style={styles.tabularText}
                          className="font-semibold text-sm text-obsidian"
                        >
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
                          if (canAdjust) {
                            setOfferDrafts((prev) => ({
                              ...prev,
                              [req.deliveryId]: clampOffer(
                                pending.offeredFee,
                                req.fairbandFloor,
                                req.fairbandCeiling
                              ),
                            }));
                            setExpandedId(req.deliveryId);
                          } else {
                            void handleAcceptInitialOffer(req);
                          }
                        }}
                        className="h-11 rounded-xl"
                      />
                    </View>
                  ) : isExpanded && canAdjust ? (
                    <View style={styles.counterPanel}>
                      <View style={styles.counterHeader}>
                        <Text style={styles.counterEyebrow}>Counter offer</Text>
                        <Pressable
                          onPress={() => handleToggleCounter(req)}
                          disabled={biddingId === req.deliveryId}
                          hitSlop={10}
                          accessibilityRole="button"
                          accessibilityLabel="Close counter offer"
                          style={({ pressed }) => [
                            styles.counterCloseBtn,
                            pressed && { opacity: 0.7 },
                          ]}
                        >
                          <X size={15} color="#475569" strokeWidth={2.2} />
                        </Pressable>
                      </View>

                      <View style={styles.counterReadout}>
                        <Text style={styles.counterAmount}>
                          {formatNaira(draftOffer)}
                        </Text>
                        <Text
                          style={[
                            styles.counterDelta,
                            draftDelta > 0
                              ? styles.counterDeltaUp
                              : draftDelta < 0
                                ? styles.counterDeltaDown
                                : styles.counterDeltaFlat,
                          ]}
                        >
                          {draftDelta > 0
                            ? `+${formatNaira(draftDelta)} above offer`
                            : draftDelta < 0
                              ? `−${formatNaira(Math.abs(draftDelta))} below offer`
                              : "Matches sender offer"}
                        </Text>
                      </View>

                      <CounterOfferSlider
                        min={req.fairbandFloor}
                        max={req.fairbandCeiling}
                        value={draftOffer}
                        senderOffer={req.senderOfferFee}
                        step={OFFER_STEP_NGN}
                        disabled={biddingId === req.deliveryId}
                        onChange={(nextVal) =>
                          setOfferDrafts((prev) => ({
                            ...prev,
                            [req.deliveryId]: nextVal,
                          }))
                        }
                        onDragStateChange={setIsSliding}
                      />

                      <View style={styles.counterSubmitWrap}>
                        <Button
                          label={
                            draftDelta === 0
                              ? `Accept ${formatNaira(draftOffer)}`
                              : `Send offer · ${formatNaira(draftOffer)}`
                          }
                          loading={biddingId === req.deliveryId}
                          disabled={biddingId === req.deliveryId}
                          onPress={() =>
                            draftDelta === 0
                              ? void handleAcceptInitialOffer(req)
                              : void handleSubmitBid(req, draftOffer, defaultEta)
                          }
                          className="h-12 rounded-xl"
                        />
                      </View>
                    </View>
                  ) : (
                    <View className="flex-row gap-2.5">
                      <View className="flex-1">
                        <Button
                          label={`Accept ${formatNaira(req.senderOfferFee)}`}
                          loading={biddingId === req.deliveryId}
                          disabled={biddingId === req.deliveryId}
                          onPress={() => void handleAcceptInitialOffer(req)}
                          className="h-12 rounded-xl"
                        />
                      </View>
                      {canAdjust ? (
                        <Pressable
                          onPress={() => handleToggleCounter(req)}
                          disabled={biddingId === req.deliveryId}
                          className="h-12 px-4 rounded-xl border bg-surface-subtle border-surface-border flex-row items-center justify-center gap-1.5 active:opacity-80"
                        >
                          <SlidersHorizontal size={15} color="#0B0F19" />
                          <Text className="font-semibold text-sm text-obsidian">
                            Counter
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>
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
  focusedCard: {
    borderColor: "#059669",
    borderWidth: 2,
  },
  tabularText: {
    fontVariant: ["tabular-nums"],
  },
  counterPanel: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#E2E8F0",
    paddingTop: 14,
  },
  counterHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  counterEyebrow: {
    fontSize: 12,
    fontWeight: "600",
    color: "#64748B",
    letterSpacing: 0.2,
  },
  counterCloseBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "#F1F5F9",
    alignItems: "center",
    justifyContent: "center",
  },
  counterReadout: {
    alignItems: "center",
    marginTop: 6,
    marginBottom: 14,
  },
  counterAmount: {
    fontSize: 32,
    fontWeight: "700",
    color: "#0B0F19",
    letterSpacing: -0.8,
    fontVariant: ["tabular-nums"],
  },
  counterDelta: {
    fontSize: 12,
    fontWeight: "600",
    marginTop: 2,
    fontVariant: ["tabular-nums"],
  },
  counterDeltaUp: {
    color: "#047857",
  },
  counterDeltaDown: {
    color: "#475569",
  },
  counterDeltaFlat: {
    color: "#64748B",
  },
  sliderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  stepBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    alignItems: "center",
    justifyContent: "center",
  },
  stepBtnPressed: {
    backgroundColor: "#E2E8F0",
  },
  stepBtnDisabled: {
    backgroundColor: "#F8FAFC",
    borderColor: "#F1F5F9",
    opacity: 0.55,
  },
  trackTouchArea: {
    flex: 1,
    height: 44,
    justifyContent: "center",
  },
  railBase: {
    position: "absolute",
    left: SLIDER_THUMB_RADIUS,
    right: SLIDER_THUMB_RADIUS,
    height: SLIDER_RAIL_HEIGHT,
    borderRadius: SLIDER_RAIL_HEIGHT / 2,
    backgroundColor: "#E2E8F0",
  },
  railFill: {
    position: "absolute",
    left: SLIDER_THUMB_RADIUS,
    height: SLIDER_RAIL_HEIGHT,
    borderRadius: SLIDER_RAIL_HEIGHT / 2,
    backgroundColor: "#059669",
  },
  anchorTick: {
    position: "absolute",
    width: 2,
    height: 14,
    borderRadius: 1,
    backgroundColor: "#0B0F19",
    opacity: 0.35,
  },
  sliderThumb: {
    position: "absolute",
    width: SLIDER_THUMB_SIZE,
    height: SLIDER_THUMB_SIZE,
    borderRadius: SLIDER_THUMB_RADIUS,
    backgroundColor: "#FFFFFF",
    borderWidth: 2.5,
    borderColor: "#059669",
    shadowColor: "#0B0F19",
    shadowOpacity: 0.16,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  sliderBoundsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 4,
    paddingHorizontal: 52,
  },
  sliderBoundText: {
    fontSize: 11,
    fontWeight: "500",
    color: "#64748B",
    fontVariant: ["tabular-nums"],
  },
  sliderAnchorLabel: {
    fontSize: 11,
    fontWeight: "500",
    color: "#94A3B8",
    fontVariant: ["tabular-nums"],
  },
  counterSubmitWrap: {
    marginTop: 16,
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