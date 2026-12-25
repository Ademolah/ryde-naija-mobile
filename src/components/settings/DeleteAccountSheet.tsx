import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  AlertTriangle,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react-native";
import { toast } from "@/lib/feedback";
import {
  deleteUserAccount,
  fetchDeletionEligibility,
  type DeletionEligibility,
} from "@/lib/settings-api";
import { extractApiError, primitiveStyles } from "./SettingsPrimitives";

interface DeleteAccountSheetProps {
  visible: boolean;
  initialEligibility: DeletionEligibility;
  retainedDataNotice: string;
  onClose: () => void;
  onDeleted: () => Promise<void>;
}

const REASON_OPTIONS = [
  "No longer need the app",
  "Too few deliveries or riders",
  "Switching to another service",
  "Privacy concerns",
];

export function DeleteAccountSheet({
  visible,
  initialEligibility,
  retainedDataNotice,
  onClose,
  onDeleted,
}: DeleteAccountSheetProps) {
  const insets = useSafeAreaInsets();
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [eligibility, setEligibility] =
    useState<DeletionEligibility>(initialEligibility);
  const [selectedReason, setSelectedReason] = useState<string>("");
  const [confirmText, setConfirmText] = useState("");
  const [deleting, setDeleting] = useState(false);

  const runCheck = useCallback(async () => {
    setChecking(true);
    setCheckError(null);
    try {
      const fresh = await fetchDeletionEligibility();
      setEligibility(fresh);
    } catch (err) {
      setCheckError(
        extractApiError(
          err,
          "Could not verify account status right now. Tap retry."
        )
      );
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    if (!visible) return;
    setEligibility(initialEligibility);
    setSelectedReason("");
    setConfirmText("");
    setCheckError(null);
    void runCheck();
  }, [visible, initialEligibility, runCheck]);

  const canDeleteNow =
    !checking &&
    !checkError &&
    eligibility.canDelete &&
    confirmText.trim() === "DELETE" &&
    !deleting;

  const handleDelete = async () => {
    if (!canDeleteNow) return;
    setDeleting(true);
    try {
      await deleteUserAccount({
        confirmation: "DELETE",
        ...(selectedReason ? { reason: selectedReason } : {}),
      });
      await onDeleted();
    } catch (err) {
      toast.error(
        "Deletion blocked",
        extractApiError(
          err,
          "Could not delete your account right now. Please try again."
        )
      );
      void runCheck();
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {
        if (!deleting) onClose();
      }}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={primitiveStyles.modalBackdrop}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => {
            if (!deleting) onClose();
          }}
          accessibilityLabel="Close delete account modal"
        />

        <View
          style={[
            primitiveStyles.sheet,
            styles.sheetMaxHeight,
            { paddingBottom: Math.max(insets.bottom, 16) + 12 },
          ]}
        >
          <View style={primitiveStyles.handle} />

          <View style={primitiveStyles.sheetHeader}>
            <View style={styles.titleRow}>
              <AlertTriangle size={18} color="#C62828" strokeWidth={2} />
              <Text style={primitiveStyles.sheetTitle}>Delete account</Text>
            </View>
            <Pressable
              disabled={deleting}
              onPress={onClose}
              style={primitiveStyles.sheetCloseBtn}
              hitSlop={8}
            >
              <X size={16} color="#0B0F19" strokeWidth={2} />
            </Pressable>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {checking ? (
              <View style={styles.stateBox}>
                <ActivityIndicator size="small" color="#0B0F19" />
                <Text style={styles.stateText}>
                  Checking active deliveries, payouts & wallet balance...
                </Text>
              </View>
            ) : checkError ? (
              <View style={styles.noticeBox}>
                <Text style={styles.noticeHeading}>
                  Could not verify status
                </Text>
                <Text style={styles.noticeBody}>{checkError}</Text>
                <Pressable
                  onPress={() => void runCheck()}
                  style={styles.retryBtn}
                >
                  <RefreshCw size={13} color="#0B0F19" strokeWidth={2} />
                  <Text style={styles.retryBtnText}>Retry check</Text>
                </Pressable>
              </View>
            ) : !eligibility.canDelete ? (
              <View style={styles.noticeBox}>
                <Text style={styles.noticeHeading}>
                  Resolve these items first
                </Text>
                <View style={styles.blockerList}>
                  {eligibility.blockers.map((b) => (
                    <Text key={b.code} style={styles.noticeBody}>
                      — {b.message}
                    </Text>
                  ))}
                </View>
                <Pressable
                  onPress={() => void runCheck()}
                  style={styles.retryBtn}
                >
                  <RefreshCw size={13} color="#0B0F19" strokeWidth={2} />
                  <Text style={styles.retryBtnText}>Re-check eligibility</Text>
                </Pressable>
              </View>
            ) : (
              <>
                <View style={styles.noticeBox}>
                  <Text style={styles.noticeHeading}>
                    This action is permanent and cannot be undone.
                  </Text>
                  <Text style={styles.noticeBody}>{retainedDataNotice}</Text>
                </View>

                <Text style={styles.label}>Why are you leaving? (optional)</Text>
                <View style={styles.reasonRow}>
                  {REASON_OPTIONS.map((option) => {
                    const active = selectedReason === option;
                    return (
                      <Pressable
                        key={option}
                        onPress={() =>
                          setSelectedReason((prev) =>
                            prev === option ? "" : option
                          )
                        }
                        style={[
                          styles.reasonChip,
                          active && styles.reasonChipActive,
                        ]}
                      >
                        <Text
                          style={[
                            styles.reasonChipText,
                            active && styles.reasonChipTextActive,
                          ]}
                        >
                          {option}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <Text style={[styles.label, { marginTop: 18 }]}>
                  Type <Text style={styles.deleteToken}>DELETE</Text> to confirm
                </Text>
                <TextInput
                  value={confirmText}
                  onChangeText={setConfirmText}
                  placeholder="DELETE"
                  placeholderTextColor="#9CA3AF"
                  autoCapitalize="characters"
                  autoCorrect={false}
                  editable={!deleting}
                  style={styles.confirmInput}
                />

                <View style={styles.actionsRow}>
                  <Pressable
                    disabled={deleting}
                    onPress={onClose}
                    style={styles.cancelBtn}
                  >
                    <Text style={styles.cancelBtnText}>Keep account</Text>
                  </Pressable>

                  <Pressable
                    disabled={!canDeleteNow}
                    onPress={() => void handleDelete()}
                    style={[
                      styles.deleteBtn,
                      !canDeleteNow && styles.deleteBtnDisabled,
                    ]}
                  >
                    {deleting ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <>
                        <Trash2 size={15} color="#FFFFFF" strokeWidth={2} />
                        <Text style={styles.deleteBtnText}>Delete forever</Text>
                      </>
                    )}
                  </Pressable>
                </View>
              </>
            )}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheetMaxHeight: {
    maxHeight: "90%",
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
  },
  stateBox: {
    paddingVertical: 30,
    alignItems: "center",
    gap: 10,
  },
  stateText: {
    fontSize: 13,
    color: "#6B6B6B",
    textAlign: "center",
  },
  noticeBox: {
    padding: 14,
    borderRadius: 10,
    backgroundColor: "#F4F4F5",
    marginBottom: 18,
    gap: 6,
  },
  noticeHeading: {
    fontSize: 13.5,
    fontWeight: "600",
    color: "#0B0F19",
  },
  noticeBody: {
    fontSize: 12.5,
    lineHeight: 18,
    color: "#52525B",
  },
  blockerList: {
    gap: 5,
    marginTop: 2,
  },
  retryBtn: {
    marginTop: 6,
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#D4D4D8",
  },
  retryBtnText: {
    fontSize: 12.5,
    fontWeight: "600",
    color: "#0B0F19",
  },
  label: {
    fontSize: 12.5,
    fontWeight: "600",
    color: "#0B0F19",
    marginBottom: 8,
  },
  deleteToken: {
    fontWeight: "700",
    color: "#C62828",
  },
  reasonRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  reasonChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#E4E4E7",
    backgroundColor: "#FFFFFF",
  },
  reasonChipActive: {
    backgroundColor: "#0B0F19",
    borderColor: "#0B0F19",
  },
  reasonChipText: {
    fontSize: 12.5,
    fontWeight: "500",
    color: "#3F3F46",
  },
  reasonChipTextActive: {
    color: "#FFFFFF",
    fontWeight: "600",
  },
  confirmInput: {
    height: 48,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#D4D4D8",
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 14,
    fontSize: 15,
    fontWeight: "700",
    letterSpacing: 1.5,
    color: "#0B0F19",
    marginBottom: 18,
  },
  actionsRow: {
    flexDirection: "row",
    gap: 10,
  },
  cancelBtn: {
    flex: 1,
    height: 48,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#D4D4D8",
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  cancelBtnText: {
    fontSize: 13.5,
    fontWeight: "600",
    color: "#0B0F19",
  },
  deleteBtn: {
    flex: 1,
    height: 48,
    borderRadius: 10,
    backgroundColor: "#C62828",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  deleteBtnDisabled: {
    opacity: 0.35,
  },
  deleteBtnText: {
    fontSize: 13.5,
    fontWeight: "600",
    color: "#FFFFFF",
  },
});