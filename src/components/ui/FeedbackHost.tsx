import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  Animated,
  Easing,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
  XCircle,
} from "lucide-react-native";
import {
  dismissToast,
  getFeedbackSnapshot,
  resolveConfirm,
  subscribeFeedback,
  type ToastVariant,
} from "@/lib/feedback";

const VARIANT_META: Record<
  ToastVariant,
  { accent: string; bg: string; Icon: typeof CheckCircle2 }
> = {
  success: {
    accent: "#10B981",
    bg: "rgba(16, 185, 129, 0.16)",
    Icon: CheckCircle2,
  },
  error: {
    accent: "#EF4444",
    bg: "rgba(239, 68, 68, 0.16)",
    Icon: XCircle,
  },
  warning: {
    accent: "#F59E0B",
    bg: "rgba(245, 158, 11, 0.16)",
    Icon: AlertTriangle,
  },
  info: {
    accent: "#3B82F6",
    bg: "rgba(59, 130, 246, 0.16)",
    Icon: Info,
  },
};

export function FeedbackHost() {
  const insets = useSafeAreaInsets();
  const { toast, confirm } = useSyncExternalStore(
    subscribeFeedback,
    getFeedbackSnapshot,
    getFeedbackSnapshot
  );

  // Toast animation state (separate values so native & JS drivers never mix)
  const translateY = useRef(new Animated.Value(-28)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const progress = useRef(new Animated.Value(1)).current;
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Selected choice chip inside confirmation sheet
  const [selectedChoice, setSelectedChoice] = useState<string | undefined>(
    undefined
  );

  useEffect(() => {
    setSelectedChoice(undefined);
  }, [confirm?.id]);

  const animateOut = useCallback(
    (toastId: number) => {
      if (hideTimerRef.current) {
        clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
      Animated.parallel([
        Animated.timing(translateY, {
          toValue: -24,
          duration: 180,
          easing: Easing.in(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 0,
          duration: 160,
          useNativeDriver: true,
        }),
      ]).start(() => {
        dismissToast(toastId);
      });
    },
    [translateY, opacity]
  );

  useEffect(() => {
    if (!toast) return;

    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }

    translateY.setValue(-28);
    opacity.setValue(0);
    progress.setValue(1);

    const enterAnim = Animated.parallel([
      Animated.spring(translateY, {
        toValue: 0,
        damping: 20,
        stiffness: 260,
        mass: 0.8,
        useNativeDriver: true,
      }),
      Animated.timing(opacity, {
        toValue: 1,
        duration: 180,
        useNativeDriver: true,
      }),
    ]);

    const barAnim = Animated.timing(progress, {
      toValue: 0,
      duration: toast.durationMs,
      easing: Easing.linear,
      useNativeDriver: false,
    });

    enterAnim.start();
    barAnim.start();

    hideTimerRef.current = setTimeout(() => {
      animateOut(toast.id);
    }, toast.durationMs);

    return () => {
      enterAnim.stop();
      barAnim.stop();
      if (hideTimerRef.current) {
        clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
    };
  }, [toast?.id, toast?.durationMs, translateY, opacity, progress, animateOut]);

  const meta = toast ? VARIANT_META[toast.variant] : null;
  const barWidth = progress.interpolate({
    inputRange: [0, 1],
    outputRange: ["0%", "100%"],
  });

  const isDanger = confirm?.tone === "danger";

  return (
    <>
      {/* Global Non-Blocking Top Toast Overlay */}
      {toast && meta ? (
        <View
          pointerEvents="box-none"
          style={[
            styles.toastOverlay,
            { top: Math.max(insets.top, 12) + 8 },
          ]}
        >
          <Animated.View
            style={[
              styles.toastCard,
              {
                opacity,
                transform: [{ translateY }],
              },
            ]}
          >
            <Pressable
              onPress={() => animateOut(toast.id)}
              style={styles.toastRow}
              accessibilityRole="alert"
            >
              <View style={[styles.iconWrap, { backgroundColor: meta.bg }]}>
                <meta.Icon size={18} color={meta.accent} strokeWidth={2.3} />
              </View>

              <View style={styles.toastTextWrap}>
                <Text style={styles.toastTitle} numberOfLines={2}>
                  {toast.title}
                </Text>
                {toast.message ? (
                  <Text style={styles.toastMessage} numberOfLines={3}>
                    {toast.message}
                  </Text>
                ) : null}
              </View>

              <Pressable
                onPress={() => animateOut(toast.id)}
                hitSlop={10}
                style={styles.closeBtn}
                accessibilityLabel="Dismiss notification"
              >
                <X size={15} color="#94A3B8" strokeWidth={2.2} />
              </Pressable>
            </Pressable>

            <View style={styles.toastProgressTrack}>
              <Animated.View
                style={[
                  styles.toastProgressFill,
                  { width: barWidth, backgroundColor: meta.accent },
                ]}
              />
            </View>
          </Animated.View>
        </View>
      ) : null}

      {/* Branded Bottom-Sheet Confirmation Modal */}
      <Modal
        visible={confirm !== null}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => resolveConfirm({ confirmed: false })}
      >
        <View style={styles.modalBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => resolveConfirm({ confirmed: false })}
          />

          {confirm ? (
            <View
              style={[
                styles.sheetContainer,
                { paddingBottom: Math.max(insets.bottom, 16) + 8 },
              ]}
            >
              <View style={styles.sheetHandle} />

              <View style={styles.sheetHeader}>
                <View
                  style={[
                    styles.sheetIconWrap,
                    {
                      backgroundColor: isDanger
                        ? "rgba(220, 38, 38, 0.1)"
                        : "#ECFDF5",
                    },
                  ]}
                >
                  <AlertTriangle
                    size={20}
                    color={isDanger ? "#DC2626" : "#059669"}
                    strokeWidth={2.2}
                  />
                </View>

                <Text style={styles.sheetTitle}>{confirm.title}</Text>
                {confirm.message ? (
                  <Text style={styles.sheetMessage}>{confirm.message}</Text>
                ) : null}
              </View>

              {confirm.choices && confirm.choices.length > 0 ? (
                <View style={styles.choicesSection}>
                  <Text style={styles.choicesLabel}>
                    {confirm.choicesTitle ?? "Select a reason (optional)"}
                  </Text>
                  <View style={styles.choicesWrap}>
                    {confirm.choices.map((item) => {
                      const active = selectedChoice === item;
                      return (
                        <Pressable
                          key={item}
                          onPress={() =>
                            setSelectedChoice((prev) =>
                              prev === item ? undefined : item
                            )
                          }
                          style={[
                            styles.choiceChip,
                            active &&
                              (isDanger
                                ? styles.choiceChipDangerActive
                                : styles.choiceChipActive),
                          ]}
                        >
                          <Text
                            style={[
                              styles.choiceChipText,
                              active && styles.choiceChipTextActive,
                            ]}
                          >
                            {item}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ) : null}

              <View style={styles.sheetActions}>
                <Pressable
                  onPress={() =>
                    resolveConfirm({
                      confirmed: true,
                      choice: selectedChoice,
                    })
                  }
                  style={[
                    styles.confirmBtn,
                    isDanger && styles.confirmBtnDanger,
                  ]}
                >
                  <Text style={styles.confirmBtnText}>
                    {confirm.confirmLabel ?? "Confirm"}
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => resolveConfirm({ confirmed: false })}
                  style={styles.cancelBtn}
                >
                  <Text style={styles.cancelBtnText}>
                    {confirm.cancelLabel ?? "Cancel"}
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : null}
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  toastOverlay: {
    position: "absolute",
    left: 16,
    right: 16,
    zIndex: 9999,
    elevation: 24,
  },
  toastCard: {
    backgroundColor: "#0B0F19",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.12)",
    overflow: "hidden",
    shadowColor: "#000000",
    shadowOpacity: 0.28,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 18,
  },
  toastRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 13,
    gap: 12,
  },
  iconWrap: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  toastTextWrap: {
    flex: 1,
  },
  toastTitle: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "700",
    lineHeight: 19,
  },
  toastMessage: {
    color: "#CBD5E1",
    fontSize: 12,
    lineHeight: 17,
    marginTop: 2,
  },
  closeBtn: {
    padding: 4,
    alignSelf: "flex-start",
  },
  toastProgressTrack: {
    height: 3,
    width: "100%",
    backgroundColor: "rgba(255, 255, 255, 0.08)",
  },
  toastProgressFill: {
    height: "100%",
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(11, 15, 25, 0.55)",
    justifyContent: "flex-end",
  },
  sheetContainer: {
    backgroundColor: "#FFFFFF",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 22,
    paddingTop: 10,
    borderTopWidth: 1,
    borderColor: "#E2E8F0",
  },
  sheetHandle: {
    alignSelf: "center",
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: "#CBD5E1",
    marginBottom: 18,
  },
  sheetHeader: {
    alignItems: "flex-start",
    marginBottom: 18,
  },
  sheetIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  sheetTitle: {
    color: "#0B0F19",
    fontSize: 20,
    fontWeight: "700",
    letterSpacing: -0.3,
  },
  sheetMessage: {
    color: "#64748B",
    fontSize: 14,
    lineHeight: 20,
    marginTop: 6,
  },
  choicesSection: {
    marginBottom: 20,
  },
  choicesLabel: {
    color: "#334155",
    fontSize: 12,
    fontWeight: "600",
    marginBottom: 10,
  },
  choicesWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  choiceChip: {
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  choiceChipActive: {
    backgroundColor: "#0B0F19",
    borderColor: "#0B0F19",
  },
  choiceChipDangerActive: {
    backgroundColor: "#DC2626",
    borderColor: "#DC2626",
  },
  choiceChipText: {
    color: "#334155",
    fontSize: 13,
    fontWeight: "600",
  },
  choiceChipTextActive: {
    color: "#FFFFFF",
  },
  sheetActions: {
    gap: 10,
  },
  confirmBtn: {
    height: 50,
    borderRadius: 14,
    backgroundColor: "#0B0F19",
    alignItems: "center",
    justifyContent: "center",
  },
  confirmBtnDanger: {
    backgroundColor: "#DC2626",
  },
  confirmBtnText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "700",
  },
  cancelBtn: {
    height: 48,
    borderRadius: 14,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    alignItems: "center",
    justifyContent: "center",
  },
  cancelBtnText: {
    color: "#0B0F19",
    fontSize: 15,
    fontWeight: "600",
  },
});