import { useEffect, useState } from "react";
import {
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
import { X } from "lucide-react-native";
import { Button } from "@/components/ui/Button";
import { toast } from "@/lib/feedback";
import type { VehicleClass } from "@/store/auth.store";
import {
  submitProfileChangeRequest,
  type ChangeRequestType,
  type OpenChangeRequest,
} from "@/lib/settings-api";
import {
  extractApiError,
  formatChangeRequestLabel,
  primitiveStyles,
} from "./SettingsPrimitives";

interface ChangeRequestSheetProps {
  visible: boolean;
  initialType: ChangeRequestType;
  allowedTypes: ChangeRequestType[];
  onClose: () => void;
  onSubmitted: (created: OpenChangeRequest) => void;
}

const VEHICLE_OPTIONS: { key: VehicleClass; label: string }[] = [
  { key: "BIKE", label: "Bike" },
  { key: "MINI_VAN", label: "Van" },
  { key: "TRUCK", label: "Truck" },
];

const CITY_OPTIONS: { key: string; label: string }[] = [
  { key: "LOS", label: "Lagos (LOS)" },
  { key: "ABV", label: "Abuja (ABV)" },
  { key: "PHC", label: "Port Harcourt (PHC)" },
];

export function ChangeRequestSheet({
  visible,
  initialType,
  allowedTypes,
  onClose,
  onSubmitted,
}: ChangeRequestSheetProps) {
  const insets = useSafeAreaInsets();
  const [requestType, setRequestType] =
    useState<ChangeRequestType>(initialType);
  const [reason, setReason] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [vehicleClass, setVehicleClass] = useState<VehicleClass>("BIKE");
  const [plateNumber, setPlateNumber] = useState("");
  const [makeModel, setMakeModel] = useState("");
  const [cityCode, setCityCode] = useState("LOS");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setRequestType(
      allowedTypes.includes(initialType) ? initialType : allowedTypes[0]
    );
    setReason("");
    setFirstName("");
    setLastName("");
    setPlateNumber("");
    setMakeModel("");
    setVehicleClass("BIKE");
    setCityCode("LOS");
  }, [visible, initialType, allowedTypes]);

  const cleanReason = reason.trim();
  const canSubmit = cleanReason.length >= 10 && !submitting;

  const handleSubmit = async () => {
    if (!canSubmit) return;

    const details: {
      firstName?: string;
      lastName?: string;
      vehicleClass?: VehicleClass;
      plateNumber?: string;
      makeModel?: string;
      cityCode?: string;
    } = {};

    if (requestType === "LEGAL_NAME_CHANGE") {
      if (firstName.trim()) details.firstName = firstName.trim();
      if (lastName.trim()) details.lastName = lastName.trim();
    } else if (requestType === "VEHICLE_CHANGE") {
      details.vehicleClass = vehicleClass;
      if (plateNumber.trim()) details.plateNumber = plateNumber.trim().toUpperCase();
      if (makeModel.trim()) details.makeModel = makeModel.trim();
    } else if (requestType === "OPERATING_CITY_CHANGE") {
      details.cityCode = cityCode;
    }

    setSubmitting(true);
    try {
      const created = await submitProfileChangeRequest({
        requestType,
        reason: cleanReason,
        ...(Object.keys(details).length > 0 ? { requestedDetails: details } : {}),
      });
      toast.success(
        "Request submitted",
        "Our operations team will review your request shortly."
      );
      onSubmitted(created);
      onClose();
    } catch (err) {
      toast.error(
        "Could not submit request",
        extractApiError(err, "Please check your details and try again.")
      );
    } finally {
      setSubmitting(false);
    }
  };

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
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={primitiveStyles.modalBackdrop}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => {
            if (!submitting) onClose();
          }}
          accessibilityLabel="Close change request modal"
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
            <Text style={primitiveStyles.sheetTitle}>Request a change</Text>
            <Pressable
              disabled={submitting}
              onPress={onClose}
              style={primitiveStyles.sheetCloseBtn}
              hitSlop={8}
            >
              <X size={16} color="#0B0F19" strokeWidth={2.2} />
            </Pressable>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            <Text style={styles.introText}>
              Protected account details are reviewed by Senddly Ops to prevent
              fraud and keep verification records accurate.
            </Text>

            {allowedTypes.length > 1 ? (
              <>
                <Text style={styles.label}>Request type</Text>
                <View style={styles.chipRow}>
                  {allowedTypes.map((type) => {
                    const active = requestType === type;
                    return (
                      <Pressable
                        key={type}
                        onPress={() => setRequestType(type)}
                        style={[styles.chip, active && styles.chipActive]}
                      >
                        <Text
                          style={[
                            styles.chipText,
                            active && styles.chipTextActive,
                          ]}
                        >
                          {formatChangeRequestLabel(type)}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </>
            ) : null}

            {requestType === "LEGAL_NAME_CHANGE" ? (
              <View style={styles.extraGroup}>
                <Text style={styles.label}>Requested first name (optional)</Text>
                <TextInput
                  value={firstName}
                  onChangeText={setFirstName}
                  placeholder="Exact spelling on your ID"
                  placeholderTextColor="#94A3B8"
                  autoCapitalize="words"
                  maxLength={80}
                  style={styles.input}
                />
                <Text style={[styles.label, { marginTop: 12 }]}>
                  Requested last name (optional)
                </Text>
                <TextInput
                  value={lastName}
                  onChangeText={setLastName}
                  placeholder="Exact surname on your ID"
                  placeholderTextColor="#94A3B8"
                  autoCapitalize="words"
                  maxLength={80}
                  style={styles.input}
                />
              </View>
            ) : null}

            {requestType === "VEHICLE_CHANGE" ? (
              <View style={styles.extraGroup}>
                <Text style={styles.label}>New vehicle class</Text>
                <View style={styles.chipRow}>
                  {VEHICLE_OPTIONS.map((opt) => {
                    const active = vehicleClass === opt.key;
                    return (
                      <Pressable
                        key={opt.key}
                        onPress={() => setVehicleClass(opt.key)}
                        style={[styles.chip, active && styles.chipActive]}
                      >
                        <Text
                          style={[
                            styles.chipText,
                            active && styles.chipTextActive,
                          ]}
                        >
                          {opt.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <Text style={[styles.label, { marginTop: 12 }]}>
                  New plate number (optional)
                </Text>
                <TextInput
                  value={plateNumber}
                  onChangeText={(v) => setPlateNumber(v.toUpperCase())}
                  placeholder="e.g. KJA-123AB"
                  placeholderTextColor="#94A3B8"
                  autoCapitalize="characters"
                  maxLength={20}
                  style={styles.input}
                />

                <Text style={[styles.label, { marginTop: 12 }]}>
                  Make & model (optional)
                </Text>
                <TextInput
                  value={makeModel}
                  onChangeText={setMakeModel}
                  placeholder="e.g. Bajaj Boxer BM150"
                  placeholderTextColor="#94A3B8"
                  maxLength={100}
                  style={styles.input}
                />
              </View>
            ) : null}

            {requestType === "OPERATING_CITY_CHANGE" ? (
              <View style={styles.extraGroup}>
                <Text style={styles.label}>Preferred city</Text>
                <View style={styles.chipRow}>
                  {CITY_OPTIONS.map((opt) => {
                    const active = cityCode === opt.key;
                    return (
                      <Pressable
                        key={opt.key}
                        onPress={() => setCityCode(opt.key)}
                        style={[styles.chip, active && styles.chipActive]}
                      >
                        <Text
                          style={[
                            styles.chipText,
                            active && styles.chipTextActive,
                          ]}
                        >
                          {opt.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}

            <Text style={[styles.label, { marginTop: 14 }]}>
              Reason / details
            </Text>
            <TextInput
              value={reason}
              onChangeText={setReason}
              placeholder="Explain what needs updating and why (min. 10 characters)"
              placeholderTextColor="#94A3B8"
              multiline
              textAlignVertical="top"
              maxLength={500}
              style={styles.textArea}
            />
            <Text style={styles.counter}>
              {cleanReason.length}/500 characters
              {cleanReason.length > 0 && cleanReason.length < 10
                ? " · add at least 10 characters"
                : ""}
            </Text>

            <View style={{ marginTop: 14 }}>
              <Button
                label="Submit request"
                loading={submitting}
                disabled={!canSubmit}
                onPress={() => void handleSubmit()}
              />
            </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheetMaxHeight: {
    maxHeight: "88%",
  },
  introText: {
    fontSize: 12,
    lineHeight: 18,
    color: "#64748B",
    marginBottom: 14,
  },
  label: {
    fontSize: 12,
    fontWeight: "600",
    color: "#0B0F19",
    marginBottom: 7,
  },
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    backgroundColor: "#F8FAFC",
  },
  chipActive: {
    backgroundColor: "#0B0F19",
    borderColor: "#0B0F19",
  },
  chipText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#475569",
  },
  chipTextActive: {
    color: "#FFFFFF",
  },
  extraGroup: {
    marginTop: 14,
  },
  input: {
    height: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    backgroundColor: "#F8FAFC",
    paddingHorizontal: 13,
    fontSize: 14,
    color: "#0B0F19",
  },
  textArea: {
    minHeight: 96,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    backgroundColor: "#F8FAFC",
    paddingHorizontal: 13,
    paddingVertical: 11,
    fontSize: 14,
    color: "#0B0F19",
  },
  counter: {
    fontSize: 11,
    color: "#64748B",
    marginTop: 6,
  },
});