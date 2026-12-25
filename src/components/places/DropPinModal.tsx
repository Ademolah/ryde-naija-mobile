import { useEffect, useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { CheckCircle2, X } from "lucide-react-native";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { toast } from "@/lib/feedback";
import {
  CITY_OPTIONS,
  extractApiError,
  getCityLabel,
  parseLatLngInput,
  savePinnedPlace,
  type CityCode,
  type PlaceSuggestion,
} from "@/lib/places";

interface DropPinModalProps {
  visible: boolean;
  cityCode: CityCode;
  initialQuery: string;
  onClose: () => void;
  onSaved: (place: PlaceSuggestion) => void;
}

export function DropPinModal({
  visible,
  cityCode,
  initialQuery,
  onClose,
  onSaved,
}: DropPinModalProps) {
  const [name, setName] = useState("");
  const [area, setArea] = useState("");
  const [landmarkNote, setLandmarkNote] = useState("");
  const [coordsRaw, setCoordsRaw] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (visible) {
      setName(initialQuery);
      setArea("");
      setLandmarkNote("");
      setCoordsRaw("");
    }
  }, [visible, initialQuery]);

  const parsedCoords = parseLatLngInput(coordsRaw);
  const sampleCoords =
    CITY_OPTIONS.find((c) => c.code === cityCode)?.sampleCoords ?? "6.4474, 3.4723";

  const handleSave = async () => {
    if (name.trim().length < 2) {
      toast.warning("Name required", "Enter the estate, street, or gate name.");
      return;
    }
    if (!parsedCoords) {
      toast.info(
        "Coordinates needed",
        "Paste latitude and longitude from Google Maps or WhatsApp (e.g. " +
          sampleCoords +
          ")."
      );
      return;
    }

    setSaving(true);
    try {
      const saved = await savePinnedPlace({
        name: name.trim(),
        area: area.trim() || null,
        landmarkNote: landmarkNote.trim() || null,
        lat: parsedCoords.lat,
        lng: parsedCoords.lng,
        cityCode,
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.success(
        saved.created ? "Place saved" : "Matched existing pin",
        saved.plusCode ? `Plus Code: ${saved.plusCode}` : saved.name
      );
      onSaved(saved);
      onClose();
    } catch (err: unknown) {
      toast.error(
        "Could not save pin",
        extractApiError(err, "Check the coordinates and try again.")
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView className="flex-1 bg-surface">
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          className="flex-1"
        >
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingBottom: 32 }}
            className="px-6 pt-4"
          >
            {/* Header */}
            <View className="flex-row items-center justify-between mb-6">
              <View>
                <Text className="font-bold text-xl tracking-tight text-obsidian">
                  Add a missing place
                </Text>
                <Text className="text-xs text-slate-secondary mt-0.5">
                  Saving inside {getCityLabel(cityCode)} ({cityCode})
                </Text>
              </View>
              <Pressable
                onPress={onClose}
                className="w-9 h-9 rounded-full border border-surface-border bg-surface-subtle items-center justify-center"
              >
                <X size={17} color="#0B0F19" />
              </Pressable>
            </View>

            <View className="gap-4 mb-5">
              <Input
                label="Place or estate name"
                value={name}
                onChangeText={setName}
                placeholder="e.g. Coral Court Estate Gate 2"
                autoCapitalize="words"
              />
              <Input
                label="Area or district (optional)"
                value={area}
                onChangeText={setArea}
                placeholder="e.g. Ajah, Lugbe, or Woji"
                autoCapitalize="words"
              />
              <Input
                label="Landmark or gate note (optional)"
                value={landmarkNote}
                onChangeText={setLandmarkNote}
                placeholder="e.g. Grey gate opposite Total station"
              />
              <View>
                <Input
                  label="Coordinates (paste Google Maps / WhatsApp pin)"
                  value={coordsRaw}
                  onChangeText={setCoordsRaw}
                  placeholder={`e.g. ${sampleCoords}`}
                  autoCapitalize="none"
                />
                {parsedCoords ? (
                  <View className="flex-row items-center gap-1.5 mt-1.5 px-1">
                    <CheckCircle2 size={13} color="#059669" />
                    <Text className="text-xs text-emerald-700 font-medium">
                      Detected: {parsedCoords.lat.toFixed(5)},{" "}
                      {parsedCoords.lng.toFixed(5)}
                    </Text>
                  </View>
                ) : coordsRaw.trim().length > 0 ? (
                  <Text className="text-xs text-amber-700 mt-1.5 px-1">
                    Include decimal latitude and longitude separated by a comma.
                  </Text>
                ) : null}
              </View>
            </View>

            <View className="rounded-xl bg-surface-subtle border border-surface-border p-3.5 mb-6">
              <Text className="text-xs text-slate-secondary leading-4">
                Saved pins get a Senddly Plus Code and immediately show up for
                future deliveries in {getCityLabel(cityCode)}.
              </Text>
            </View>

            <Button
              label="Save & use this address"
              loading={saving}
              onPress={handleSave}
            />
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}