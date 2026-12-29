import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  AppState,
  type AppStateStatus,
  Easing,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useRouter, useSegments } from "expo-router";
import { ChevronRight, MessageSquare, X } from "lucide-react-native";
import { useAuthStore } from "@/store/auth.store";
import { useChatStore } from "@/store/chat.store";
import {
  ACTIVE_RIDER_STATUSES,
  type ActiveRiderTrip,
  isActiveRiderStatus,
  useActiveTripStore,
} from "@/store/active-trip.store";
import { supabase } from "@/lib/supabase";
import { getSocket } from "@/lib/socket";

const RIDER_ACTIVE_COLUMNS =
  "id, rider_id, tracking_code, status, pickup_address, dropoff_address, recipient_name, agreed_delivery_fee, sender_offer_fee, updated_at";

// Matches `tabBarStyle.height` (64) in `src/app/(rider)/_layout.tsx`
const TAB_BAR_HEIGHT = 64;

function getRiderStatusLabel(status: string): string {
  switch (status) {
    case "ASSIGNED":
      return "Head to pickup";
    case "RIDER_AT_PICKUP":
      return "At pickup";
    case "PICKED_UP":
      return "Picked up";
    case "IN_TRANSIT":
      return "In transit";
    case "RIDER_AT_DROPOFF":
      return "At drop-off";
    default:
      return "Ongoing delivery";
  }
}

function getTripDestinationHint(trip: ActiveRiderTrip): string {
  const isPickupStage =
    trip.status === "ASSIGNED" || trip.status === "RIDER_AT_PICKUP";
  const address = isPickupStage ? trip.pickupAddress : trip.dropoffAddress;
  if (address?.trim()) return address.trim();
  if (trip.recipientName?.trim()) return trip.recipientName.trim();
  return "Tap to return to active delivery";
}

function formatNaira(amount: number): string {
  return `₦${Math.round(amount).toLocaleString("en-NG")}`;
}

function normalizeTripRow(row: Record<string, unknown>): ActiveRiderTrip {
  const strOrNull = (val: unknown): string | null =>
    typeof val === "string" && val.trim().length > 0 ? val.trim() : null;
  const numOrNull = (val: unknown): number | null => {
    if (val === null || val === undefined || val === "") return null;
    const parsed = Number(val);
    return Number.isFinite(parsed) ? parsed : null;
  };

  return {
    id: String(row.id),
    trackingCode: strOrNull(row.tracking_code),
    status: strOrNull(row.status) ?? "ASSIGNED",
    pickupAddress: strOrNull(row.pickup_address),
    dropoffAddress: strOrNull(row.dropoff_address),
    recipientName: strOrNull(row.recipient_name),
    deliveryFeeNgn:
      numOrNull(row.agreed_delivery_fee) ?? numOrNull(row.sender_offer_fee),
    updatedAt: strOrNull(row.updated_at),
  };
}

export function ActiveTripBanner() {
  const router = useRouter();
  const segments = useSegments() as string[];
  const segmentKey = segments.join("/");

  const user = useAuthStore((s) => s.user);
  const userId = user?.id ?? null;

  // Use rider_profile.id immediately if the auth payload already includes it
  const storeRiderProfileId = useMemo(() => {
    const meta = user as
      | (typeof user & {
          rider_profile_id?: string | null;
          rider_profile?: { id?: string | null } | null;
        })
      | null;
    const candidate = meta?.rider_profile?.id ?? meta?.rider_profile_id ?? null;
    return typeof candidate === "string" && candidate.trim().length > 0
      ? candidate.trim()
      : null;
  }, [user]);

  const trips = useActiveTripStore((s) => s.trips);
  const setTrips = useActiveTripStore((s) => s.setTrips);
  const updateTripStatus = useActiveTripStore((s) => s.updateTripStatus);
  const removeTrip = useActiveTripStore((s) => s.removeTrip);
  const clearTrips = useActiveTripStore((s) => s.clearTrips);

  const unreadByDelivery = useChatStore((s) => s.unreadByDelivery);

  const [pickerOpen, setPickerOpen] = useState(false);

  const reqIdRef = useRef(0);
  const prevUserIdRef = useRef<string | null>(null);
  const riderProfileIdRef = useRef<{ userId: string; id: string } | null>(null);
  const pulseAnim = useRef(new Animated.Value(0)).current;

  const firstSegment = segments[0];
  const inOtherGroup =
    typeof firstSegment === "string" &&
    firstSegment.startsWith("(") &&
    firstSegment !== "(rider)";
  const onHiddenTripRoute = segments.some(
    (s) => s === "active-trip" || s === "chat"
  );
  const isVisibleOnCurrentScreen = !inOtherGroup && !onHiddenTripRoute;

  const primaryTrip = trips[0] ?? null;

  const totalUnread = useMemo(
    () =>
      trips.reduce((sum, trip) => sum + (unreadByDelivery[trip.id] ?? 0), 0),
    [trips, unreadByDelivery]
  );

  // Reset cached profile ID and trips when user signs out or switches account
  useEffect(() => {
    if (prevUserIdRef.current !== userId) {
      riderProfileIdRef.current = null;
      if (prevUserIdRef.current) {
        clearTrips();
        setPickerOpen(false);
      }
    }
    prevUserIdRef.current = userId;
  }, [userId, clearTrips]);

  const resolveRiderProfileId = useCallback(async (): Promise<string | null> => {
    if (!userId) return null;

    if (storeRiderProfileId) {
      riderProfileIdRef.current = { userId, id: storeRiderProfileId };
      return storeRiderProfileId;
    }

    if (riderProfileIdRef.current?.userId === userId) {
      return riderProfileIdRef.current.id;
    }

    const { data, error } = await supabase
      .from("rider_profiles")
      .select("id")
      .eq("user_id", userId)
      .maybeSingle();

    if (error) {
      if (__DEV__) {
        console.warn(
          "[ACTIVE_TRIP_BANNER] rider_profiles lookup error:",
          error.message
        );
      }
      return null;
    }

    if (!data?.id) {
      if (__DEV__) {
        console.warn(
          "[ACTIVE_TRIP_BANNER] no rider_profiles row found for user_id:",
          userId
        );
      }
      return null;
    }

    const resolvedId = String(data.id);
    riderProfileIdRef.current = { userId, id: resolvedId };
    return resolvedId;
  }, [userId, storeRiderProfileId]);

  const fetchActiveTrips = useCallback(async () => {
    if (!userId) {
      clearTrips();
      return;
    }

    const reqId = ++reqIdRef.current;
    const riderProfileId = await resolveRiderProfileId();
    if (reqId !== reqIdRef.current) return;

    let dbRows: ActiveRiderTrip[] = [];
    let queryFailed = false;

    if (riderProfileId) {
      const { data, error } = await supabase
        .from("deliveries")
        .select(RIDER_ACTIVE_COLUMNS)
        .eq("rider_id", riderProfileId)
        .in("status", [...ACTIVE_RIDER_STATUSES])
        .order("updated_at", { ascending: false, nullsFirst: false })
        .order("id", { ascending: false })
        .limit(10);

      if (reqId !== reqIdRef.current) return;

      if (error) {
        queryFailed = true;
        if (__DEV__) {
          console.warn(
            "[ACTIVE_TRIP_BANNER] deliveries fetch error:",
            error.message
          );
        }
      } else {
        dbRows = ((data ?? []) as Record<string, unknown>[]).map(
          normalizeTripRow
        );
      }
    } else {
      queryFailed = true;
    }

    if (__DEV__) {
      console.log("[ACTIVE_TRIP_BANNER] fetch result", {
        userId,
        riderProfileId,
        dbCount: dbRows.length,
        queryFailed,
        storeCount: useActiveTripStore.getState().trips.length,
      });
    }

    if (dbRows.length > 0) {
      setTrips(dbRows);
      return;
    }

    // Verify in-memory trips before clearing (protects against profile lookup errors
    // while still clearing trips that completed, cancelled, or were reassigned)
    const existing = useActiveTripStore.getState().trips;
    if (existing.length > 0) {
      const { data: verifyRows, error: verifyErr } = await supabase
        .from("deliveries")
        .select(RIDER_ACTIVE_COLUMNS)
        .in(
          "id",
          existing.map((t) => t.id)
        );

      if (reqId !== reqIdRef.current || verifyErr) return;

      const stillActive = ((verifyRows ?? []) as Record<string, unknown>[])
        .filter((row) => {
          if (riderProfileId && !queryFailed && row.rider_id) {
            return String(row.rider_id) === riderProfileId;
          }
          return true;
        })
        .map(normalizeTripRow)
        .filter((t) => isActiveRiderStatus(t.status));

      setTrips(stillActive);
      return;
    }

    if (!queryFailed) {
      setTrips([]);
    }
  }, [userId, resolveRiderProfileId, setTrips, clearTrips]);

  // Run whenever userId hydrates or user returns to a visible rider tab
  useEffect(() => {
    if (isVisibleOnCurrentScreen) {
      void fetchActiveTrips();
    }
  }, [isVisibleOnCurrentScreen, userId, fetchActiveTrips]);

  useEffect(() => {
    if (__DEV__) {
      console.log("[ACTIVE_TRIP_BANNER] state", {
        segments: segmentKey,
        userId,
        isVisibleOnCurrentScreen,
        tripCount: trips.length,
      });
    }
  }, [segmentKey, userId, isVisibleOnCurrentScreen, trips.length]);

  // Live updates via Socket.IO + AppState foreground resume
  useEffect(() => {
    if (!userId) return;

    let mounted = true;
    let activeSocket: Awaited<ReturnType<typeof getSocket>> | null = null;

    const onAssigned = () => {
      if (mounted) void fetchActiveTrips();
    };

    const onStatusChanged = (payload: {
      deliveryId?: string;
      status?: string;
    }) => {
      if (!mounted) return;
      if (payload?.deliveryId && payload?.status) {
        if (!isActiveRiderStatus(payload.status)) {
          removeTrip(payload.deliveryId);
        } else {
          updateTripStatus(payload.deliveryId, payload.status);
        }
      }
      void fetchActiveTrips();
    };

    const onCancelled = (payload: { deliveryId?: string }) => {
      if (!mounted) return;
      if (payload?.deliveryId) removeTrip(payload.deliveryId);
      void fetchActiveTrips();
    };

    const onConnect = () => {
      if (mounted) void fetchActiveTrips();
    };

    const appStateSub = AppState.addEventListener(
      "change",
      (nextState: AppStateStatus) => {
        if (nextState === "active" && mounted) {
          void fetchActiveTrips();
        }
      }
    );

    const attach = async () => {
      try {
        const socket = await getSocket();
        if (!mounted) return;
        activeSocket = socket;
        socket.on("connect", onConnect);
        socket.on("delivery:assigned", onAssigned);
        socket.on("delivery:status_changed", onStatusChanged);
        socket.on("delivery:cancelled", onCancelled);
      } catch {
        // Focus/AppState fetches still cover recovery
      }
    };

    void attach();

    return () => {
      mounted = false;
      appStateSub.remove();
      if (activeSocket) {
        activeSocket.off("connect", onConnect);
        activeSocket.off("delivery:assigned", onAssigned);
        activeSocket.off("delivery:status_changed", onStatusChanged);
        activeSocket.off("delivery:cancelled", onCancelled);
      }
    };
  }, [userId, fetchActiveTrips, updateTripStatus, removeTrip]);

  // Subtle live pulse dot while banner is displayed
  useEffect(() => {
    if (!primaryTrip || !isVisibleOnCurrentScreen) {
      pulseAnim.setValue(0);
      return;
    }

    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 1000,
          easing: Easing.out(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 0,
          duration: 1000,
          easing: Easing.in(Easing.ease),
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [primaryTrip, isVisibleOnCurrentScreen, pulseAnim]);

  const openTrip = useCallback(
    (deliveryId: string) => {
      setPickerOpen(false);
      router.push({
        pathname: "/(rider)/active-trip/[id]",
        params: { id: deliveryId },
      });
    },
    [router]
  );

  if (!isVisibleOnCurrentScreen || !primaryTrip) {
    return null;
  }

  const hasMultiple = trips.length > 1;
  const unreadLabel = totalUnread > 9 ? "9+" : String(totalUnread);

  return (
    <>
      <View collapsable={false} style={styles.container}>
        <Pressable
          onPress={() =>
            hasMultiple ? setPickerOpen(true) : openTrip(primaryTrip.id)
          }
          accessibilityRole="button"
          accessibilityLabel={
            hasMultiple
              ? `View ${trips.length} ongoing deliveries`
              : "Resume ongoing delivery"
          }
          style={({ pressed }) => [styles.banner, pressed && styles.pressed]}
        >
          <View style={styles.dotWrap}>
            <Animated.View
              style={[
                styles.dotHalo,
                {
                  opacity: pulseAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.55, 0],
                  }),
                  transform: [
                    {
                      scale: pulseAnim.interpolate({
                        inputRange: [0, 1],
                        outputRange: [1, 2.2],
                      }),
                    },
                  ],
                },
              ]}
            />
            <View style={styles.dotCore} />
          </View>

          <View style={styles.textWrap}>
            <View style={styles.topLine}>
              <Text numberOfLines={1} style={styles.statusText}>
                {getRiderStatusLabel(primaryTrip.status)}
              </Text>
              {primaryTrip.trackingCode ? (
                <Text numberOfLines={1} style={styles.trackingText}>
                  · {primaryTrip.trackingCode}
                </Text>
              ) : null}
              {hasMultiple ? (
                <View style={styles.countBadge}>
                  <Text style={styles.countBadgeText}>+{trips.length - 1}</Text>
                </View>
              ) : null}
            </View>
            <Text numberOfLines={1} style={styles.subtitleText}>
              {hasMultiple
                ? `${trips.length} ongoing deliveries · Tap to choose`
                : getTripDestinationHint(primaryTrip)}
            </Text>
          </View>

          {totalUnread > 0 ? (
            <View style={styles.unreadPill}>
              <MessageSquare size={12} color="#FFFFFF" strokeWidth={2.4} />
              <Text style={styles.unreadText}>{unreadLabel}</Text>
            </View>
          ) : null}

          <View style={styles.resumePill}>
            <Text style={styles.resumeText}>
              {hasMultiple ? "View" : "Resume"}
            </Text>
            <ChevronRight size={14} color="#0B0F19" strokeWidth={2.6} />
          </View>
        </Pressable>
      </View>

      <Modal
        visible={pickerOpen}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setPickerOpen(false)}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setPickerOpen(false)}
        >
          <Pressable
            style={styles.modalSheet}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Ongoing deliveries</Text>
              <Pressable
                onPress={() => setPickerOpen(false)}
                hitSlop={10}
                accessibilityLabel="Close ongoing deliveries"
                style={styles.modalClose}
              >
                <X size={18} color="#94A3B8" strokeWidth={2.2} />
              </Pressable>
            </View>

            <ScrollView style={styles.modalList}>
              {trips.map((trip) => {
                const unread = unreadByDelivery[trip.id] ?? 0;
                return (
                  <Pressable
                    key={trip.id}
                    onPress={() => openTrip(trip.id)}
                    style={({ pressed }) => [
                      styles.modalRow,
                      pressed && styles.pressed,
                    ]}
                  >
                    <View style={styles.modalRowBody}>
                      <View style={styles.topLine}>
                        <View style={styles.dotCore} />
                        <Text numberOfLines={1} style={styles.modalRowStatus}>
                          {getRiderStatusLabel(trip.status)}
                        </Text>
                        {trip.trackingCode ? (
                          <Text numberOfLines={1} style={styles.trackingText}>
                            · {trip.trackingCode}
                          </Text>
                        ) : null}
                      </View>
                      <Text numberOfLines={1} style={styles.modalRowAddress}>
                        {getTripDestinationHint(trip)}
                      </Text>
                    </View>

                    <View style={styles.modalRowRight}>
                      {trip.deliveryFeeNgn !== null ? (
                        <Text style={styles.modalRowFee}>
                          {formatNaira(trip.deliveryFeeNgn)}
                        </Text>
                      ) : null}
                      {unread > 0 ? (
                        <View style={styles.unreadPill}>
                          <Text style={styles.unreadText}>
                            {unread > 9 ? "9+" : unread}
                          </Text>
                        </View>
                      ) : (
                        <ChevronRight
                          size={16}
                          color="#94A3B8"
                          strokeWidth={2.2}
                        />
                      )}
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    position: "absolute",
    left: 12,
    right: 12,
    bottom: TAB_BAR_HEIGHT + 10,
    zIndex: 999,
    elevation: 24,
  },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 16,
    backgroundColor: "#0B0F19",
    borderWidth: 1,
    borderColor: "rgba(16, 185, 129, 0.35)",
    shadowColor: "#0B0F19",
    shadowOpacity: 0.24,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 24,
  },
  dotWrap: {
    width: 14,
    height: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  dotHalo: {
    position: "absolute",
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: "#10B981",
  },
  dotCore: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "#10B981",
  },
  textWrap: {
    flex: 1,
    minWidth: 0,
  },
  topLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  statusText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "700",
    letterSpacing: -0.2,
    flexShrink: 1,
  },
  trackingText: {
    color: "#94A3B8",
    fontSize: 11.5,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  countBadge: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 999,
    backgroundColor: "rgba(16, 185, 129, 0.2)",
  },
  countBadgeText: {
    color: "#6EE7B7",
    fontSize: 10.5,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  subtitleText: {
    color: "#CBD5E1",
    fontSize: 11.5,
    marginTop: 2,
  },
  unreadPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 7,
    height: 22,
    borderRadius: 11,
    backgroundColor: "#059669",
  },
  unreadText: {
    color: "#FFFFFF",
    fontSize: 10.5,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  resumePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingLeft: 10,
    paddingRight: 7,
    height: 32,
    borderRadius: 10,
    backgroundColor: "#10B981",
  },
  resumeText: {
    color: "#0B0F19",
    fontSize: 12,
    fontWeight: "700",
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(11, 15, 25, 0.55)",
    justifyContent: "flex-end",
    padding: 16,
    paddingBottom: 28,
  },
  modalSheet: {
    backgroundColor: "#1A1D23",
    borderRadius: 22,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    paddingTop: 14,
    paddingHorizontal: 16,
    paddingBottom: 16,
    maxHeight: "60%",
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  modalTitle: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "700",
  },
  modalClose: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "#232730",
    alignItems: "center",
    justifyContent: "center",
  },
  modalList: {
    maxHeight: 280,
  },
  modalRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    backgroundColor: "#232730",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.06)",
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 8,
  },
  modalRowBody: {
    flex: 1,
    minWidth: 0,
  },
  modalRowStatus: {
    color: "#FFFFFF",
    fontSize: 13.5,
    fontWeight: "700",
  },
  modalRowAddress: {
    color: "#CBD5E1",
    fontSize: 12,
    marginTop: 4,
  },
  modalRowRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  modalRowFee: {
    color: "#6EE7B7",
    fontSize: 13,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  pressed: {
    opacity: 0.85,
  },
});