import { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import { Camera, RefreshCw } from "lucide-react-native";
import { api } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";

export default function ActiveTripScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();

  const [step, setStep] = useState<"pickup" | "dropoff">("pickup");
  const [pin, setPin] = useState("");
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleCapturePhoto = async () => {
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== "granted") {
      Alert.alert(
        "Camera permission required",
        "Allow camera access to take a proof-of-delivery photo."
      );
      return;
    }

    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      aspect: [4, 3],
      quality: 0.7,
    });

    if (result.canceled || !result.assets?.[0]) return;

    const asset = result.assets[0];
    setPhotoUri(asset.uri);
    setPhotoUrl(null);
    setUploading(true);

    try {
      const response = await fetch(asset.uri);
      const arrayBuffer = await response.arrayBuffer();
      const filePath = `${id}/${step}-${Date.now()}.jpg`;

      const { error: uploadError } = await supabase.storage
        .from("delivery-proofs")
        .upload(filePath, arrayBuffer, {
          contentType: "image/jpeg",
          upsert: false,
        });

      if (uploadError) throw uploadError;

      const { data: publicUrlData } = supabase.storage
        .from("delivery-proofs")
        .getPublicUrl(filePath);

      setPhotoUrl(publicUrlData.publicUrl);
    } catch (err: unknown) {
      setPhotoUri(null);
      const message =
        err instanceof Error ? err.message : "Could not upload photo.";
      Alert.alert("Upload failed", message);
    } finally {
      setUploading(false);
    }
  };

  const handleConfirm = async () => {
    if (pin.trim().length !== 4) {
      Alert.alert("Invalid PIN", "Enter the 4-digit code.");
      return;
    }

    if (!photoUrl) {
      Alert.alert(
        "Photo proof required",
        "Please take a clear photo of the package before continuing."
      );
      return;
    }

    setLoading(true);
    try {
      if (step === "pickup") {
        await api.post(`/dispatch/deliveries/${id}/pickup`, {
          pickupPin: pin.trim(),
          pickupPhotoUrl: photoUrl,
        });
        setPin("");
        setPhotoUri(null);
        setPhotoUrl(null);
        setStep("dropoff");
        Alert.alert("Pickup confirmed", "Safe trip to the drop-off address.");
      } else {
        await api.post(
          `/dispatch/deliveries/${id}/dropoff`,
          {
            dropoffPin: pin.trim(),
            dropoffPhotoUrl: photoUrl,
          },
          {
            headers: {
              "Idempotency-Key": `dropoff-${id}-${Date.now()}`,
            },
          }
        );
        Alert.alert(
          "Delivery complete",
          "Your earnings have been added to your wallet."
        );
        router.replace("/(rider)/earnings");
      }
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Could not verify PIN.";
      Alert.alert("Verification failed", message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-surface">
      <ScrollView
        className="px-6 pt-6"
        contentContainerStyle={{ paddingBottom: 32 }}
        keyboardShouldPersistTaps="handled"
      >
        <Text className="font-bold text-2xl tracking-tight text-obsidian">
          {step === "pickup" ? "Confirm pickup" : "Confirm drop-off"}
        </Text>
        <Text className="font-sans text-sm text-slate-secondary mt-1.5 mb-8 leading-5">
          {step === "pickup"
            ? "Ask the sender for their 4-digit pickup code and take a photo of the package to begin."
            : "Ask the recipient for their 4-digit delivery code and snap a handover photo."}
        </Text>

        <View className="gap-5 mb-8">
          <Input
            label={step === "pickup" ? "Pickup PIN" : "Delivery PIN"}
            placeholder="0000"
            value={pin}
            onChangeText={(val) => setPin(val.replace(/\D/g, "").slice(0, 4))}
            keyboardType="number-pad"
            maxLength={4}
          />

          <View>
            <Text className="font-medium text-sm text-obsidian mb-2">
              {step === "pickup" ? "Pickup photo proof" : "Delivery photo proof"}
            </Text>

            {photoUri ? (
              <View className="rounded-2xl overflow-hidden border border-surface-border bg-surface-subtle">
                <Image
                  source={{ uri: photoUri }}
                  className="w-full h-52"
                  resizeMode="cover"
                />
                {uploading ? (
                  <View className="absolute inset-0 bg-black/45 items-center justify-center">
                    <ActivityIndicator color="#FFFFFF" size="small" />
                    <Text className="font-medium text-xs text-white mt-2">
                      Uploading photo...
                    </Text>
                  </View>
                ) : (
                  <Pressable
                    onPress={handleCapturePhoto}
                    className="flex-row items-center justify-center gap-2 py-3 bg-surface border-t border-surface-border"
                  >
                    <RefreshCw size={15} color="#0B0F19" />
                    <Text className="font-semibold text-xs text-obsidian">
                      Retake photo
                    </Text>
                  </Pressable>
                )}
              </View>
            ) : (
              <Pressable
                onPress={handleCapturePhoto}
                className="h-44 rounded-2xl border border-dashed border-surface-border bg-surface-subtle items-center justify-center gap-2"
              >
                <View className="w-11 h-11 rounded-full bg-surface border border-surface-border items-center justify-center">
                  <Camera size={20} color="#0B0F19" />
                </View>
                <Text className="font-semibold text-sm text-obsidian">
                  Take photo
                </Text>
                <Text className="font-sans text-xs text-slate-secondary">
                  Opens your device camera
                </Text>
              </Pressable>
            )}
          </View>
        </View>

        <Button
          label={step === "pickup" ? "Start delivery" : "Complete delivery"}
          loading={loading}
          disabled={uploading || !photoUrl || pin.trim().length !== 4}
          onPress={handleConfirm}
        />
      </ScrollView>
    </SafeAreaView>
  );
}