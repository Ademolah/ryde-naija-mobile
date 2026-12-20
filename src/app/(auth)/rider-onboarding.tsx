import { useEffect, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import {
  ArrowLeft,
  ArrowRight,
  Bike,
  Car,
  Check,
  LogOut,
  Truck,
} from "lucide-react-native";
import { api } from "@/lib/api";
import { toast } from "@/lib/feedback";
import { useAuthStore, type VehicleClass } from "@/store/auth.store";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";

type FuelType = "PMS" | "CNG" | "EV";

const VEHICLE_OPTIONS: Array<{
  key: VehicleClass;
  label: string;
  desc: string;
  defaultCapacity: string;
  icon: typeof Bike;
}> = [
  {
    key: "BIKE",
    label: "Bike",
    desc: "Documents & small parcels",
    defaultCapacity: "55",
    icon: Bike,
  },
  {
    key: "MINI_VAN",
    label: "Van",
    desc: "Boxes & fragile cargo",
    defaultCapacity: "800",
    icon: Car,
  },
  {
    key: "TRUCK",
    label: "Truck",
    desc: "Bulk & heavy freight",
    defaultCapacity: "3500",
    icon: Truck,
  },
];

const FUEL_OPTIONS: Array<{ key: FuelType; label: string }> = [
  { key: "PMS", label: "Petrol (PMS)" },
  { key: "CNG", label: "CNG" },
  { key: "EV", label: "Electric" },
];

const STEP_TITLES = [
  { title: "Your vehicle", sub: "Select the exact vehicle class you operate." },
  { title: "Driver credentials", sub: "FRSC license and compliance permits." },
  { title: "Two guarantors", sub: "Required contacts for package security." },
] as const;

function formatNigerianLocalPhone(raw: string): string {
  const digits = raw.replace(/\D/g, "").replace(/^0+/, "").slice(0, 10);
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)} ${digits.slice(3)}`;
  return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`;
}

function toE164Nigeria(localFormatted: string): string {
  return `+234${localFormatted.replace(/\D/g, "")}`;
}

function formatIsoDateInput(raw: string): string {
  const digits = raw.replace(/\D/g, "").slice(0, 8);
  if (digits.length <= 4) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 4)}-${digits.slice(4)}`;
  return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6)}`;
}

function isValidFutureDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const parsed = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return false;
  if (parsed.toISOString().slice(0, 10) !== dateStr) return false;
  const todayIso = new Date().toISOString().slice(0, 10);
  return dateStr >= todayIso;
}

function extractApiError(err: unknown, fallback: string): string {
  const data = (
    err as {
      response?: {
        data?: { message?: string; error?: { message?: string } };
      };
    }
  )?.response?.data;
  if (data?.message) return data.message;
  if (data?.error?.message) return data.error.message;
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

export default function RiderOnboardingScreen() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const fetchMe = useAuthStore((s) => s.fetchMe);
  const signOut = useAuthStore((s) => s.signOut);

  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [submitting, setSubmitting] = useState(false);

  // Explicitly null so no rider silently defaults to BIKE
  const [vehicleClass, setVehicleClass] = useState<VehicleClass | null>(null);
  const [plateNumber, setPlateNumber] = useState("");
  const [makeModel, setMakeModel] = useState("");
  const [fuelType, setFuelType] = useState<FuelType>("PMS");
  const [boxCapacity, setBoxCapacity] = useState("");
  const [roadworthinessExpiry, setRoadworthinessExpiry] = useState("");
  const [insuranceExpiry, setInsuranceExpiry] = useState("");

  const [licenseNumber, setLicenseNumber] = useState("");
  const [lasdriCardNumber, setLasdriCardNumber] = useState("");
  const [lassraId, setLassraId] = useState("");

  const [guarantor1Name, setGuarantor1Name] = useState("");
  const [guarantor1Phone, setGuarantor1Phone] = useState("");
  const [guarantor2Name, setGuarantor2Name] = useState("");
  const [guarantor2Phone, setGuarantor2Phone] = useState("");

  // Guard: force NIN verification before vehicle/license onboarding
  useEffect(() => {
    if (!user) return;
    if (user.kyc_tier !== 2) {
      router.replace("/(auth)/verify-nin");
    } else if (user.rider_profile_id && user.vehicle_class) {
      router.replace("/(rider)/radar");
    }
  }, [user, router]);

  const handleSelectVehicle = (next: VehicleClass) => {
    setVehicleClass(next);
    const meta = VEHICLE_OPTIONS.find((v) => v.key === next);
    if (meta && !boxCapacity) {
      setBoxCapacity(meta.defaultCapacity);
    } else if (meta && ["55", "800", "3500"].includes(boxCapacity)) {
      setBoxCapacity(meta.defaultCapacity);
    }
  };

  const validateStep0 = (): boolean => {
    if (!vehicleClass) {
      toast.warning("Select vehicle type", "Choose Bike, Van, or Truck to continue.");
      return false;
    }
    if (plateNumber.trim().length < 5) {
      toast.warning("Plate number required", "Enter a valid vehicle plate number.");
      return false;
    }
    if (makeModel.trim().length < 2) {
      toast.warning("Make & model required", "Example: Bajaj Boxer 150 or Suzuki Every.");
      return false;
    }
    const capacityNum = Number(boxCapacity);
    if (!Number.isInteger(capacityNum) || capacityNum < 20 || capacityNum > 10000) {
      toast.warning("Invalid capacity", "Enter cargo capacity between 20 and 10,000 liters.");
      return false;
    }
    if (!isValidFutureDate(roadworthinessExpiry)) {
      toast.warning(
        "Invalid roadworthiness date",
        "Enter a valid future expiry date (YYYY-MM-DD)."
      );
      return false;
    }
    if (!isValidFutureDate(insuranceExpiry)) {
      toast.warning(
        "Invalid insurance date",
        "Enter a valid future expiry date (YYYY-MM-DD)."
      );
      return false;
    }
    return true;
  };

  const validateStep1 = (): boolean => {
    if (licenseNumber.trim().length < 8) {
      toast.warning(
        "License number required",
        "Enter your valid FRSC rider or driver license number (min 8 characters)."
      );
      return false;
    }
    return true;
  };

  const validateStep2 = (): boolean => {
    const g1Digits = guarantor1Phone.replace(/\D/g, "");
    const g2Digits = guarantor2Phone.replace(/\D/g, "");
    const g1E164 = toE164Nigeria(guarantor1Phone);
    const g2E164 = toE164Nigeria(guarantor2Phone);

    if (guarantor1Name.trim().length < 2 || guarantor2Name.trim().length < 2) {
      toast.warning("Guarantor names required", "Enter full names for both guarantors.");
      return false;
    }
    if (g1Digits.length !== 10 || g2Digits.length !== 10) {
      toast.warning(
        "Invalid guarantor phone",
        "Enter 10 digits after +234 for each guarantor."
      );
      return false;
    }
    if (g1E164 === g2E164) {
      toast.warning(
        "Duplicate phone number",
        "Use two different phone numbers for your guarantors."
      );
      return false;
    }
    if (user?.phone_number && (g1E164 === user.phone_number || g2E164 === user.phone_number)) {
      toast.warning(
        "Use another contact",
        "You cannot list your own phone number as a guarantor."
      );
      return false;
    }
    return true;
  };

  const handleNext = () => {
    if (step === 0 && validateStep0()) setStep(1);
    else if (step === 1 && validateStep1()) setStep(2);
  };

  const handleSubmit = async () => {
    if (!validateStep0() || !validateStep1() || !validateStep2() || !vehicleClass) {
      return;
    }

    setSubmitting(true);
    try {
      await api.post("/auth/kyc/rider", {
        licenseNumber: licenseNumber.trim().toUpperCase(),
        lasdriCardNumber: lasdriCardNumber.trim() || undefined,
        lassraId: lassraId.trim() || undefined,
        guarantor1Name: guarantor1Name.trim(),
        guarantor1Phone: toE164Nigeria(guarantor1Phone),
        guarantor2Name: guarantor2Name.trim(),
        guarantor2Phone: toE164Nigeria(guarantor2Phone),
        vehicle: {
          vehicleClass,
          plateNumber: plateNumber.trim().toUpperCase(),
          makeModel: makeModel.trim(),
          fuelType,
          boxCapacityLiters: Number(boxCapacity),
          roadworthinessExpiry,
          insuranceExpiry,
        },
      });

      await fetchMe();
      toast.success(
        "Profile submitted",
        "Your vehicle and license are now under review."
      );
      router.replace("/(rider)/radar");
    } catch (err: unknown) {
      toast.error(
        "Submission failed",
        extractApiError(err, "Could not save your courier details.")
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignOut = async () => {
    await signOut();
    router.replace("/(auth)/onboarding");
  };

  return (
    <SafeAreaView className="flex-1 bg-surface">
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        className="flex-1"
      >
        <ScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: 40 }}
          className="px-6 pt-4"
        >
          {/* Header */}
          <View className="flex-row items-center justify-between mb-6">
            <View className="flex-row items-center gap-3">
              {step > 0 ? (
                <Pressable
                  onPress={() => setStep((prev) => (prev - 1) as 0 | 1 | 2)}
                  className="w-10 h-10 rounded-full border border-surface-border bg-surface-subtle items-center justify-center"
                >
                  <ArrowLeft size={18} color="#0B0F19" />
                </Pressable>
              ) : null}
              <View>
                <Text className="font-sans text-[11px] uppercase tracking-wider text-slate-secondary">
                  Step {step + 1} of 3
                </Text>
                <Text className="font-bold text-xl tracking-tight text-obsidian">
                  {STEP_TITLES[step].title}
                </Text>
              </View>
            </View>

            <Pressable
              onPress={handleSignOut}
              hitSlop={10}
              className="flex-row items-center gap-1.5 px-3 py-2 rounded-full border border-surface-border bg-surface-subtle"
            >
              <LogOut size={13} color="#0B0F19" />
              <Text className="font-medium text-xs text-obsidian">Sign out</Text>
            </Pressable>
          </View>

          {/* Progress Rail */}
          <View className="flex-row gap-2 mb-5">
            {[0, 1, 2].map((idx) => (
              <View
                key={idx}
                className={`flex-1 h-1 rounded-full ${
                  idx <= step ? "bg-obsidian" : "bg-surface-border"
                }`}
              />
            ))}
          </View>

          <Text className="font-sans text-sm text-slate-secondary mb-6">
            {STEP_TITLES[step].sub}
          </Text>

          {/* Step 0: Vehicle */}
          {step === 0 ? (
            <View className="gap-5 mb-8">
              <View>
                <Text className="font-medium text-sm text-obsidian mb-2.5">
                  Vehicle class
                </Text>
                <View className="flex-row gap-2.5">
                  {VEHICLE_OPTIONS.map((opt) => {
                    const Icon = opt.icon;
                    const selected = vehicleClass === opt.key;
                    return (
                      <Pressable
                        key={opt.key}
                        onPress={() => handleSelectVehicle(opt.key)}
                        className={`flex-1 p-3.5 rounded-2xl border ${
                          selected
                            ? "bg-obsidian border-obsidian"
                            : "bg-surface border-surface-border"
                        }`}
                      >
                        <View className="flex-row items-center justify-between mb-3">
                          <Icon
                            size={19}
                            color={selected ? "#FFFFFF" : "#0B0F19"}
                            strokeWidth={1.9}
                          />
                          {selected ? (
                            <Check size={14} color="#FFFFFF" strokeWidth={2.5} />
                          ) : null}
                        </View>
                        <Text
                          className={`font-semibold text-[13px] ${
                            selected ? "text-surface" : "text-obsidian"
                          }`}
                        >
                          {opt.label}
                        </Text>
                        <Text
                          numberOfLines={2}
                          className={`font-sans text-[10px] leading-4 mt-0.5 ${
                            selected ? "text-surface/75" : "text-slate-secondary"
                          }`}
                        >
                          {opt.desc}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <Input
                label="Plate number"
                placeholder="e.g. KJA-482XY"
                value={plateNumber}
                onChangeText={(t) => setPlateNumber(t.toUpperCase())}
                autoCapitalize="characters"
                maxLength={20}
              />

              <Input
                label="Make & model"
                placeholder={
                  vehicleClass === "TRUCK"
                    ? "e.g. Iveco Daily Box Truck"
                    : vehicleClass === "MINI_VAN"
                      ? "e.g. Suzuki Every Cargo"
                      : "e.g. Bajaj Boxer BM 150"
                }
                value={makeModel}
                onChangeText={setMakeModel}
              />

              <View>
                <Text className="font-medium text-sm text-obsidian mb-2">
                  Fuel type
                </Text>
                <View className="flex-row gap-2">
                  {FUEL_OPTIONS.map((opt) => {
                    const selected = fuelType === opt.key;
                    return (
                      <Pressable
                        key={opt.key}
                        onPress={() => setFuelType(opt.key)}
                        className={`flex-1 h-11 rounded-xl border items-center justify-center ${
                          selected
                            ? "bg-obsidian border-obsidian"
                            : "bg-surface-subtle border-surface-border"
                        }`}
                      >
                        <Text
                          className={`font-semibold text-xs ${
                            selected ? "text-surface" : "text-obsidian"
                          }`}
                        >
                          {opt.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <Input
                label="Cargo capacity (liters)"
                placeholder="e.g. 55"
                value={boxCapacity}
                onChangeText={(t) => setBoxCapacity(t.replace(/\D/g, ""))}
                keyboardType="number-pad"
                maxLength={5}
              />

              <View className="flex-row gap-3">
                <View className="flex-1">
                  <Input
                    label="Roadworthiness expiry"
                    placeholder="YYYY-MM-DD"
                    value={roadworthinessExpiry}
                    onChangeText={(t) => setRoadworthinessExpiry(formatIsoDateInput(t))}
                    keyboardType="number-pad"
                    maxLength={10}
                  />
                </View>
                <View className="flex-1">
                  <Input
                    label="Insurance expiry"
                    placeholder="YYYY-MM-DD"
                    value={insuranceExpiry}
                    onChangeText={(t) => setInsuranceExpiry(formatIsoDateInput(t))}
                    keyboardType="number-pad"
                    maxLength={10}
                  />
                </View>
              </View>
            </View>
          ) : null}

          {/* Step 1: License & Permits */}
          {step === 1 ? (
            <View className="gap-5 mb-8">
              <View className="p-3.5 rounded-xl border border-surface-border bg-surface-subtle">
                <Text className="font-sans text-[11px] uppercase tracking-wider text-slate-secondary">
                  Verified NIN identity
                </Text>
                <Text className="font-semibold text-[15px] text-obsidian mt-0.5">
                  {user?.full_name ?? "Verified courier"}
                </Text>
              </View>

              <Input
                label="FRSC license number"
                placeholder="e.g. ABC12345AA67"
                value={licenseNumber}
                onChangeText={(t) => setLicenseNumber(t.toUpperCase())}
                autoCapitalize="characters"
                maxLength={40}
              />

              <Input
                label="LASDRI card number (optional)"
                placeholder="Enter card number if available"
                value={lasdriCardNumber}
                onChangeText={(t) => setLasdriCardNumber(t.toUpperCase())}
                autoCapitalize="characters"
                maxLength={40}
              />

              <Input
                label="LASSRA ID (optional)"
                placeholder="Enter ID if available"
                value={lassraId}
                onChangeText={(t) => setLassraId(t.toUpperCase())}
                autoCapitalize="characters"
                maxLength={40}
              />
            </View>
          ) : null}

          {/* Step 2: Guarantors */}
          {step === 2 ? (
            <View className="gap-6 mb-8">
              <View className="p-4 rounded-2xl border border-surface-border bg-surface-subtle gap-4">
                <Text className="font-semibold text-sm text-obsidian">
                  Guarantor 1
                </Text>
                <Input
                  label="Full name"
                  placeholder="e.g. Chinedu Okafor"
                  value={guarantor1Name}
                  onChangeText={setGuarantor1Name}
                  autoCapitalize="words"
                />
                <View>
                  <Text className="font-medium text-sm text-obsidian mb-2">
                    Phone number
                  </Text>
                  <View style={styles.phoneWrap}>
                    <View style={styles.phonePrefix}>
                      <Text className="font-semibold text-[15px] text-obsidian">
                        +234
                      </Text>
                    </View>
                    <TextInput
                      value={guarantor1Phone}
                      onChangeText={(t) =>
                        setGuarantor1Phone(formatNigerianLocalPhone(t))
                      }
                      placeholder="801 234 5678"
                      placeholderTextColor="#94A3B8"
                      keyboardType="phone-pad"
                      maxLength={12}
                      style={styles.phoneInput}
                      className="flex-1 h-full px-4 font-sans text-[15px] text-obsidian"
                    />
                  </View>
                </View>
              </View>

              <View className="p-4 rounded-2xl border border-surface-border bg-surface-subtle gap-4">
                <Text className="font-semibold text-sm text-obsidian">
                  Guarantor 2
                </Text>
                <Input
                  label="Full name"
                  placeholder="e.g. Amina Yusuf"
                  value={guarantor2Name}
                  onChangeText={setGuarantor2Name}
                  autoCapitalize="words"
                />
                <View>
                  <Text className="font-medium text-sm text-obsidian mb-2">
                    Phone number
                  </Text>
                  <View style={styles.phoneWrap}>
                    <View style={styles.phonePrefix}>
                      <Text className="font-semibold text-[15px] text-obsidian">
                        +234
                      </Text>
                    </View>
                    <TextInput
                      value={guarantor2Phone}
                      onChangeText={(t) =>
                        setGuarantor2Phone(formatNigerianLocalPhone(t))
                      }
                      placeholder="802 345 6789"
                      placeholderTextColor="#94A3B8"
                      keyboardType="phone-pad"
                      maxLength={12}
                      style={styles.phoneInput}
                      className="flex-1 h-full px-4 font-sans text-[15px] text-obsidian"
                    />
                  </View>
                </View>
              </View>
            </View>
          ) : null}

          {step < 2 ? (
            <Button
              label="Continue"
              onPress={handleNext}
              rightIcon={<ArrowRight size={18} color="#FFFFFF" strokeWidth={2.2} />}
            />
          ) : (
            <Button
              label="Submit for verification"
              loading={submitting}
              onPress={() => void handleSubmit()}
            />
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  phoneWrap: {
    flexDirection: "row",
    alignItems: "center",
    height: 54,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    backgroundColor: "#FFFFFF",
    overflow: "hidden",
  },
  phonePrefix: {
    height: "100%",
    paddingHorizontal: 14,
    borderRightWidth: 1,
    borderRightColor: "#E2E8F0",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#F8FAFC",
  },
  phoneInput: {
    fontVariant: ["tabular-nums"],
  },
});