import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Star, X } from "lucide-react-native";
import { api } from "@/lib/api";
import { toast } from "@/lib/feedback";

export interface RateRiderModalProps {
  visible: boolean;
  deliveryId: string;
  trackingCode?: string;
  riderName?: string;
  currentRating?: number | null;
  currentRatingCount?: number | null;
  onClose: () => void;
  onSubmitted: (result: {
    stars: number;
    comment: string | null;
    riderRating: number;
    riderRatingCount: number;
  }) => void;
}

const STAR_LABELS: Record<number, string> = {
  1: "Poor",
  2: "Below expectations",
  3: "Okay",
  4: "Good",
  5: "Excellent",
};

function firstNameOf(fullName?: string): string {
  const first = (fullName ?? "").trim().split(/\s+/)[0];
  return first || "your rider";
}

function extractError(err: unknown): {
  status?: number;
  code?: string;
  message: string;
} {
  const res = (
    err as {
      response?: {
        status?: number;
        data?: {
          code?: string;
          message?: string;
          error?: { code?: string; message?: string };
        };
      };
    }
  )?.response;

  const message =
    res?.data?.message ||
    res?.data?.error?.message ||
    (err instanceof Error ? err.message : "Could not submit your rating.");

  return {
    status: res?.status,
    code: res?.data?.code || res?.data?.error?.code,
    message,
  };
}

export function RateRiderModal({
  visible,
  deliveryId,
  trackingCode,
  riderName,
  currentRating,
  currentRatingCount,
  onClose,
  onSubmitted,
}: RateRiderModalProps) {
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (visible) {
      setStars(0);
      setComment("");
      setSubmitting(false);
    }
  }, [visible, deliveryId]);

  const handleSubmit = async () => {
    if (stars < 1 || stars > 5 || submitting) return;
    Keyboard.dismiss();

    setSubmitting(true);
    try {
      const trimmedComment = comment.trim();
      const res = await api.post(`/dispatch/deliveries/${deliveryId}/rating`, {
        stars,
        ...(trimmedComment ? { comment: trimmedComment } : {}),
      });

      const payload = res?.data?.data as {
        rating?: { stars?: number; comment?: string | null };
        riderRating?: number;
        riderRatingCount?: number;
      };

      toast.success("Rating saved", "Thank you for rating your courier.");
      onSubmitted({
        stars: Number(payload?.rating?.stars ?? stars),
        comment: payload?.rating?.comment ?? (trimmedComment || null),
        riderRating: Number(payload?.riderRating ?? stars),
        riderRatingCount: Number(payload?.riderRatingCount ?? 1),
      });
    } catch (err: unknown) {
      const parsed = extractError(err);
      if (parsed.status === 409 && parsed.code === "ALREADY_RATED") {
        toast.info(
          "Already rated",
          "Your rating for this delivery is already saved."
        );
        onClose();
        return;
      }
      toast.error("Could not save rating", parsed.message);
    } finally {
      setSubmitting(false);
    }
  };

  const firstName = firstNameOf(riderName);
  const isDisabled = stars === 0 || submitting;
  const ratingSummary =
    typeof currentRatingCount === "number" && currentRatingCount === 0
      ? "Current rating: New"
      : typeof currentRating === "number" &&
          typeof currentRatingCount === "number" &&
          currentRatingCount > 0
        ? `Current rating: ${currentRating.toFixed(1)} across ${currentRatingCount} ${
            currentRatingCount === 1 ? "trip" : "trips"
          }`
        : null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {
        if (!submitting) onClose();
      }}
    >
      <KeyboardAvoidingView behavior="padding" style={styles.backdrop}>
        <View style={styles.card}>
          <ScrollView
            style={styles.scrollArea}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.headerRow}>
              <Text style={styles.eyebrow}>
                {trackingCode
                  ? `DELIVERY COMPLETE - ${trackingCode}`
                  : "DELIVERY COMPLETE"}
              </Text>
              <Pressable
                onPress={onClose}
                disabled={submitting}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Close rating sheet"
                style={styles.closeBtn}
              >
                <X size={16} color="#475569" strokeWidth={2.2} />
              </Pressable>
            </View>

            <Text style={styles.title}>Rate {firstName}</Text>
            <Text style={styles.subtitle}>
              Your rating updates{" "}
              {firstName === "your rider" ? "the rider's" : `${firstName}'s`}{" "}
              overall score across all completed deliveries.
            </Text>

            {ratingSummary ? (
              <Text style={styles.currentRatingText}>{ratingSummary}</Text>
            ) : null}

            <View style={styles.starsRow}>
              {[1, 2, 3, 4, 5].map((value) => {
                const active = value <= stars;
                return (
                  <Pressable
                    key={value}
                    disabled={submitting}
                    onPress={() => setStars(value)}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel={`Rate ${value} out of 5 stars`}
                    style={[
                      styles.starBtn,
                      active ? styles.starBtnActive : styles.starBtnIdle,
                    ]}
                  >
                    <Star
                      size={24}
                      color={active ? "#0B0F19" : "#CBD5E1"}
                      fill={active ? "#0B0F19" : "transparent"}
                      strokeWidth={2}
                    />
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.starCaption}>
              {stars > 0
                ? `${stars} / 5 - ${STAR_LABELS[stars]}`
                : "Tap a star to rate"}
            </Text>

            <Text style={styles.inputLabel}>COMMENT (OPTIONAL)</Text>
            <TextInput
              value={comment}
              onChangeText={setComment}
              editable={!submitting}
              multiline
              maxLength={500}
              placeholder="Note pickup speed, parcel care, or communication"
              placeholderTextColor="#94A3B8"
              style={styles.input}
              textAlignVertical="top"
            />
          </ScrollView>

          <View style={styles.footer}>
            <Pressable
              disabled={isDisabled}
              onPress={() => void handleSubmit()}
              accessibilityRole="button"
              accessibilityState={{ disabled: isDisabled, busy: submitting }}
              style={({ pressed }) => [
                styles.submitBtn,
                isDisabled && styles.submitBtnDisabled,
                pressed && !isDisabled && styles.submitBtnPressed,
              ]}
            >
              {submitting ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <Text
                  style={[
                    styles.submitBtnText,
                    isDisabled && styles.submitBtnTextDisabled,
                  ]}
                >
                  Save rating
                </Text>
              )}
            </Pressable>

            <Pressable
              disabled={submitting}
              onPress={onClose}
              hitSlop={8}
              style={styles.skipBtn}
            >
              <Text style={styles.skipBtnText}>Not now</Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(11, 15, 25, 0.56)",
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingVertical: 32,
  },
  card: {
    width: "100%",
    maxWidth: 420,
    maxHeight: "88%",
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  scrollArea: {
    flexShrink: 1,
  },
  scrollContent: {
    paddingHorizontal: 22,
    paddingTop: 22,
    paddingBottom: 16,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  eyebrow: {
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1.1,
    color: "#64748B",
    flexShrink: 1,
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 8,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    fontSize: 22,
    fontWeight: "700",
    letterSpacing: -0.4,
    color: "#0B0F19",
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 19,
    color: "#475569",
    marginTop: 6,
  },
  currentRatingText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#0B0F19",
    marginTop: 10,
    fontVariant: ["tabular-nums"],
  },
  starsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginTop: 18,
  },
  starBtn: {
    flex: 1,
    height: 50,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  starBtnIdle: {
    backgroundColor: "#F8FAFC",
    borderColor: "#E2E8F0",
  },
  starBtnActive: {
    backgroundColor: "#F1F5F9",
    borderColor: "#0B0F19",
  },
  starCaption: {
    fontSize: 12,
    fontWeight: "600",
    color: "#475569",
    textAlign: "center",
    marginTop: 8,
    fontVariant: ["tabular-nums"],
  },
  inputLabel: {
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1,
    color: "#64748B",
    marginTop: 18,
    marginBottom: 6,
  },
  input: {
    minHeight: 76,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    backgroundColor: "#F8FAFC",
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: "#0B0F19",
  },
  footer: {
    flexShrink: 0,
    paddingHorizontal: 22,
    paddingTop: 14,
    paddingBottom: 18,
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
    backgroundColor: "#FFFFFF",
    borderBottomLeftRadius: 15,
    borderBottomRightRadius: 15,
  },
  submitBtn: {
    height: 48,
    borderRadius: 10,
    backgroundColor: "#0B0F19",
    borderWidth: 1,
    borderColor: "#0B0F19",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  submitBtnDisabled: {
    backgroundColor: "#F1F5F9",
    borderColor: "#E2E8F0",
  },
  submitBtnPressed: {
    opacity: 0.9,
  },
  submitBtnText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#FFFFFF",
  },
  submitBtnTextDisabled: {
    color: "#64748B",
  },
  skipBtn: {
    marginTop: 8,
    paddingVertical: 8,
    alignItems: "center",
  },
  skipBtnText: {
    fontSize: 12.5,
    fontWeight: "600",
    color: "#64748B",
  },
});
