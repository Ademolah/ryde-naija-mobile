import { useEffect, useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Lock, ShieldCheck, X } from "lucide-react-native";
import { Button } from "@/components/ui/Button";
import { toast } from "@/lib/feedback";
import {
  updateSettingsProfile,
  type SettingsProfile,
} from "@/lib/settings-api";
import { extractApiError, primitiveStyles } from "./SettingsPrimitives";

interface ProfileEditorSheetProps {
  visible: boolean;
  profile: SettingsProfile;
  onClose: () => void;
  onSaved: (updated: SettingsProfile) => void;
  onRequestNameChange: () => void;
}

export function ProfileEditorSheet({
  visible,
  profile,
  onClose,
  onSaved,
  onRequestNameChange,
}: ProfileEditorSheetProps) {
  const insets = useSafeAreaInsets();
  const [firstName, setFirstName] = useState(profile.firstName);
  const [lastName, setLastName] = useState(profile.lastName);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    const parts = profile.fullName.trim().split(/\s+/).filter(Boolean);
    setFirstName(profile.firstName || parts[0] || "");
    setLastName(profile.lastName || parts.slice(1).join(" ") || "");
  }, [visible, profile]);

  const cleanFirst = firstName.trim();
  const cleanLast = lastName.trim();
  const isChanged =
    cleanFirst !== profile.firstName.trim() ||
    cleanLast !== profile.lastName.trim();
  const isValid = cleanFirst.length >= 2 && cleanLast.length >= 2;

  const handleSave = async () => {
    if (profile.nameLocked || !isValid || saving) return;
    setSaving(true);
    try {
      const updated = await updateSettingsProfile({
        firstName: cleanFirst,
        lastName: cleanLast,
      });
      toast.success("Profile updated", "Your name has been saved.");
      onSaved(updated);
      onClose();
    } catch (err) {
      toast.error(
        "Update failed",
        extractApiError(err, "Could not update your profile name.")
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {
        if (!saving) onClose();
      }}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={primitiveStyles.modalBackdrop}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => {
            if (!saving) onClose();
          }}
          accessibilityLabel="Close profile editor"
        />

        <View
          style={[
            primitiveStyles.sheet,
            { paddingBottom: Math.max(insets.bottom, 16) + 12 },
          ]}
        >
          <View style={primitiveStyles.handle} />

          <View style={primitiveStyles.sheetHeader}>
            <Text style={primitiveStyles.sheetTitle}>
              {profile.nameLocked ? "Verified identity" : "Edit profile"}
            </Text>
            <Pressable
              disabled={saving}
              onPress={onClose}
              style={primitiveStyles.sheetCloseBtn}
              hitSlop={8}
            >
              <X size={16} color="#0B0F19" strokeWidth={2} />
            </Pressable>
          </View>

          {profile.nameLocked ? (
            <View style={styles.lockedWrap}>
              <View style={styles.noteRow}>
                <Lock size={16} color="#111827" strokeWidth={1.9} />
                <Text style={styles.noteText}>
                  Your legal name is locked to your verified NIN so payouts and
                  compliance checks stay protected.
                </Text>
              </View>

              <View style={styles.readOnlyList}>
                <View style={styles.readOnlyField}>
                  <Text style={styles.readOnlyLabel}>Full legal name</Text>
                  <Text style={styles.readOnlyValue}>{profile.fullName}</Text>
                </View>
                <View style={styles.readOnlyDivider} />
                <View style={styles.readOnlyField}>
                  <Text style={styles.readOnlyLabel}>Phone number</Text>
                  <Text style={[styles.readOnlyValue, primitiveStyles.tabular]}>
                    {profile.phoneNumber}
                  </Text>
                </View>
                {profile.email ? (
                  <>
                    <View style={styles.readOnlyDivider} />
                    <View style={styles.readOnlyField}>
                      <Text style={styles.readOnlyLabel}>Email</Text>
                      <Text style={styles.readOnlyValue}>{profile.email}</Text>
                    </View>
                  </>
                ) : null}
                <View style={styles.readOnlyDivider} />
                <View style={styles.verifiedRow}>
                  <ShieldCheck size={15} color="#111827" strokeWidth={1.9} />
                  <Text style={styles.verifiedRowText}>
                    Tier 2 NIN verified
                  </Text>
                </View>
              </View>

              <Button
                label="Request legal name correction"
                variant="secondary"
                onPress={() => {
                  onClose();
                  onRequestNameChange();
                }}
              />
            </View>
          ) : (
            <View>
              <Text style={styles.helperText}>
                Use your real name as it appears on your government ID to keep
                NIN verification smooth later.
              </Text>

              <Text style={styles.label}>First name</Text>
              <TextInput
                value={firstName}
                onChangeText={setFirstName}
                placeholder="e.g. Chinedu"
                placeholderTextColor="#9CA3AF"
                autoCapitalize="words"
                autoCorrect={false}
                maxLength={80}
                style={styles.input}
              />

              <Text style={[styles.label, { marginTop: 14 }]}>Last name</Text>
              <TextInput
                value={lastName}
                onChangeText={setLastName}
                placeholder="e.g. Okafor"
                placeholderTextColor="#9CA3AF"
                autoCapitalize="words"
                autoCorrect={false}
                maxLength={80}
                style={styles.input}
              />

              <Text style={[styles.label, { marginTop: 14 }]}>
                Phone & email
              </Text>
              <View style={styles.metaStrip}>
                <Text style={[styles.metaValue, primitiveStyles.tabular]}>
                  {profile.phoneNumber}
                </Text>
                {profile.email ? (
                  <Text style={styles.metaValue}>{profile.email}</Text>
                ) : null}
              </View>

              <View style={{ marginTop: 20 }}>
                <Button
                  label="Save changes"
                  loading={saving}
                  disabled={!isValid || !isChanged || saving}
                  onPress={() => void handleSave()}
                />
              </View>
            </View>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  lockedWrap: {
    gap: 16,
  },
  noteRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    padding: 14,
    borderRadius: 10,
    backgroundColor: "#F4F4F5",
  },
  noteText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 19,
    color: "#3F3F46",
  },
  readOnlyList: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: "#E4E4E7",
  },
  readOnlyField: {
    paddingVertical: 13,
  },
  readOnlyDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: "#EAEAEA",
  },
  readOnlyLabel: {
    fontSize: 12,
    fontWeight: "500",
    color: "#6B6B6B",
  },
  readOnlyValue: {
    fontSize: 15,
    fontWeight: "500",
    color: "#0B0F19",
    marginTop: 2,
  },
  verifiedRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 13,
  },
  verifiedRowText: {
    fontSize: 13.5,
    fontWeight: "600",
    color: "#0B0F19",
  },
  helperText: {
    fontSize: 13,
    lineHeight: 19,
    color: "#6B6B6B",
    marginBottom: 16,
  },
  label: {
    fontSize: 12.5,
    fontWeight: "600",
    color: "#0B0F19",
    marginBottom: 6,
  },
  input: {
    height: 48,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#D4D4D8",
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 14,
    fontSize: 15,
    fontWeight: "500",
    color: "#0B0F19",
  },
  metaStrip: {
    borderRadius: 10,
    backgroundColor: "#F4F4F5",
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 3,
  },
  metaValue: {
    fontSize: 13.5,
    color: "#52525B",
    fontWeight: "500",
  },
});