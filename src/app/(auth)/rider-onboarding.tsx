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
import {
  formatNigerianLocalPhone,
  isValidNigerianPhone,
  toE164Nigeria,
} from "@/lib/phone";
import {
  useAuthStore,
  type BikeType,
  type VehicleClass,
  type VehicleFuelType,
} from "@/store/auth.store";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";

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
    desc: "Motorcycle or bicycle",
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

const BIKE_TYPE_OPTIONS: Array<{
  key: BikeType;
  label: string;
  desc: string;
}> = [
  { key: "MOTORCYCLE", label: "Motorcycle", desc: "Plate & papers required" },
  { key: "BICYCLE", label: "Bicycle", desc: "Short trips · Cycle Tag" },
];

const MOTORIZED_FUEL_OPTIONS: Array<{ key: VehicleFuelType; label: string }> = [
  { key: "PMS", label: "Petrol (PMS)" },
  { key: "CNG", label: "CNG" },
  { key: "EV", label: "Electric" },
];

const BICYCLE_FUEL_OPTIONS: Array<{ key: VehicleFuelType; label: string }> = [
  { key: "PEDAL", label: "Pedal" },
  { key: "EV", label: "Electric (E-bike)" },
];

const BICYCLE_PRESETS = [
  "City / Commuter",
  "Mountain Bike",
  "Cargo Bike",
  "E-Bike",
] as const;

const DEFAULT_CAPACITIES = ["30", "55", "800", "3500"];

const STEP_TITLES = [
  { title: "Your vehicle", sub: "Select the exact ride or vehicle you operate." },
  { title: "Guarantor", sub: "Required contact for package security." },
] as const;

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

  const [step, setStep] = useState<0 | 1>(0);
  const [submitting, setSubmitting] = useState(false);

  // Explicitly null so no rider silently defaults to BIKE
  const [vehicleClass, setVehicleClass] = useState<VehicleClass | null>(null);
  const [bikeType, setBikeType] = useState<BikeType>("MOTORCYCLE");
  const [plateNumber, setPlateNumber] = useState("");
  const [makeModel, setMakeModel] = useState("");
  const [fuelType, setFuelType] = useState<VehicleFuelType>("PMS");
  const [boxCapacity, setBoxCapacity] = useState("");
  const [roadworthinessExpiry, setRoadworthinessExpiry] = useState("");
  const [insuranceExpiry, setInsuranceExpiry] = useState("");
  const [bicycleSafetyConfirmed, setBicycleSafetyConfirmed] = useState(false);

  const [guarantor1Name, setGuarantor1Name] = useState("");
  const [guarantor1Phone, setGuarantor1Phone] = useState("");

  const isBicycle = vehicleClass === "BIKE" && bikeType === "BICYCLE";
  const activeFuelOptions = isBicycle
    ? BICYCLE_FUEL_OPTIONS
    : MOTORIZED_FUEL_OPTIONS;

  // Guard: force NIN verification before vehicle/guarantor onboarding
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
    const nextIsBicycle = next === "BIKE" && bikeType === "BICYCLE";

    if (nextIsBicycle) {
      if (fuelType !== "PEDAL" && fuelType !== "EV") {
        setFuelType("PEDAL");
      }
      if (!boxCapacity || DEFAULT_CAPACITIES.includes(boxCapacity)) {
        setBoxCapacity("30");
      }
    } else {
      if (fuelType === "PEDAL") {
        setFuelType("PMS");
      }
      if (meta && (!boxCapacity || DEFAULT_CAPACITIES.includes(boxCapacity))) {
        setBoxCapacity(meta.defaultCapacity);
      }
    }
  };

  const handleSelectBikeType = (nextBikeType: BikeType) => {
    setBikeType(nextBikeType);
    if (nextBikeType === "BICYCLE") {
      if (fuelType !== "PEDAL" && fuelType !== "EV") {
        setFuelType("PEDAL");
      }
      if (!boxCapacity || DEFAULT_CAPACITIES.includes(boxCapacity)) {
        setBoxCapacity("30");
      }
    } else {
      if (fuelType === "PEDAL") {
        setFuelType("PMS");
      }
      if (!boxCapacity || DEFAULT_CAPACITIES.includes(boxCapacity)) {
        setBoxCapacity("55");
      }
    }
  };

  const validateStep0 = (): boolean => {
    if (!vehicleClass) {
      toast.warning("Select vehicle type", "Choose Bike, Van, or Truck to continue.");
      return false;
    }

    if (isBicycle) {
      if (makeModel.trim().length < 2) {
        toast.warning(
          "Bicycle type required",
          "Pick a preset or enter your bicycle style (e.g. City / Commuter)."
        );
        return false;
      }
      const capacityNum = Number(boxCapacity);
      if (!Number.isInteger(capacityNum) || capacityNum < 10 || capacityNum > 120) {
        toast.warning(
          "Invalid bag capacity",
          "Enter delivery bag or carrier capacity between 10 and 120 liters."
        );
        return false;
      }
      if (!bicycleSafetyConfirmed) {
        toast.warning(
          "Safety check required",
          "Confirm your helmet, rear reflector/light, and delivery bag before continuing."
        );
        return false;
      }
      return true;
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
    const g1E164 = toE164Nigeria(guarantor1Phone);

    if (guarantor1Name.trim().length < 3) {
      toast.warning(
        "Guarantor name required",
        "Enter at least 3 characters for your guarantor's name."
      );
      return false;
    }
    if (!isValidNigerianPhone(guarantor1Phone)) {
      toast.warning(
        "Invalid guarantor phone",
        "Enter a valid 11-digit Nigerian number (or 10 digits after +234)."
      );
      return false;
    }
    if (user?.phone_number && g1E164 === user.phone_number) {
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
  };

  const handleSubmit = async () => {
    if (!validateStep0() || !validateStep1() || !vehicleClass) {
      return;
    }

    const vehiclePayload = isBicycle
      ? {
          vehicleClass: "BIKE" as const,
          bikeType: "BICYCLE" as const,
          makeModel: makeModel.trim(),
          fuelType: fuelType === "EV" ? ("EV" as const) : ("PEDAL" as const),
          boxCapacityLiters: Number(boxCapacity),
        }
      : {
          vehicleClass,
          ...(vehicleClass === "BIKE"
            ? { bikeType: "MOTORCYCLE" as const }
            : {}),
          plateNumber: plateNumber.trim().toUpperCase(),
          makeModel: makeModel.trim(),
          fuelType: fuelType === "PEDAL" ? ("PMS" as const) : fuelType,
          boxCapacityLiters: Number(boxCapacity),
          roadworthinessExpiry,
          insuranceExpiry,
        };

    setSubmitting(true);
    try {
      const res = await api.post("/auth/kyc/rider", {
        guarantor1Name: guarantor1Name.trim(),
        guarantor1Phone: toE164Nigeria(guarantor1Phone),
        vehicle: vehiclePayload,
      });

      const assignedTag = res?.data?.data?.vehicle?.fleet_tag as
        | string
        | null
        | undefined;

      await fetchMe();
      toast.success(
        "Profile submitted",
        assignedTag
          ? `Cycle Tag ${assignedTag} assigned. Your profile is now under review.`
          : "Your vehicle and guarantor details are now under review."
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
                  onPress={() => setStep(0)}
                  className="w-10 h-10 rounded-full border border-surface-border bg-surface-subtle items-center justify-center"
                >
                  <ArrowLeft size={18} color="#0B0F19" />
                </Pressable>
              ) : null}
              <View>
                <Text className="font-sans text-[11px] uppercase tracking-wider text-slate-secondary">
                  Step {step + 1} of 2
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
            {[0, 1].map((idx) => (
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

              {/* Motorcycle vs Bicycle Toggle */}
              {vehicleClass === "BIKE" ? (
                <View>
                  <Text className="font-medium text-sm text-obsidian mb-2">
                    Bike type
                  </Text>
                  <View className="flex-row gap-2">
                    {BIKE_TYPE_OPTIONS.map((opt) => {
                      const selected = bikeType === opt.key;
                      return (
                        <Pressable
                          key={opt.key}
                          onPress={() => handleSelectBikeType(opt.key)}
                          className={`flex-1 px-3.5 py-3 rounded-xl border ${
                            selected
                              ? "bg-obsidian border-obsidian"
                              : "bg-surface-subtle border-surface-border"
                          }`}
                        >
                          <View className="flex-row items-center justify-between">
                            <Text
                              className={`font-semibold text-xs ${
                                selected ? "text-surface" : "text-obsidian"
                              }`}
                            >
                              {opt.label}
                            </Text>
                            {selected ? (
                              <Check size={13} color="#FFFFFF" strokeWidth={2.5} />
                            ) : null}
                          </View>
                          <Text
                            className={`font-sans text-[11px] mt-0.5 ${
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
              ) : null}

              {/* Bicycle Info Callout */}
              {isBicycle ? (
                <View className="p-3.5 rounded-xl border border-surface-border bg-surface-subtle">
                  <Text className="font-semibold text-xs text-obsidian">
                    No plate number or vehicle papers required
                  </Text>
                  <Text className="font-sans text-xs text-slate-secondary mt-1 leading-5">
                    Senddly assigns a unique Cycle Tag (e.g. CYC-1001) for pickup
                    handover and routes short intra-city trips (up to 5 km pedal,
                    8 km e-bike; no fragile orders).
                  </Text>
                </View>
              ) : (
                <Input
                  label="Plate number"
                  placeholder="e.g. KJA-482XY"
                  value={plateNumber}
                  onChangeText={(t) => setPlateNumber(t.toUpperCase())}
                  autoCapitalize="characters"
                  maxLength={20}
                />
              )}

              <View className="gap-2.5">
                <Input
                  label={isBicycle ? "Bicycle type / model" : "Make & model"}
                  placeholder={
                    isBicycle
                      ? "e.g. City / Commuter Bicycle"
                      : vehicleClass === "TRUCK"
                        ? "e.g. Iveco Daily Box Truck"
                        : vehicleClass === "MINI_VAN"
                          ? "e.g. Suzuki Every Cargo"
                          : "e.g. Bajaj Boxer BM 150"
                  }
                  value={makeModel}
                  onChangeText={setMakeModel}
                />
                {isBicycle ? (
                  <View className="flex-row flex-wrap gap-2">
                    {BICYCLE_PRESETS.map((preset) => {
                      const active = makeModel === preset;
                      return (
                        <Pressable
                          key={preset}
                          onPress={() => {
                            setMakeModel(preset);
                            if (preset === "E-Bike") setFuelType("EV");
                          }}
                          className={`px-3 py-1.5 rounded-full border ${
                            active
                              ? "bg-obsidian border-obsidian"
                              : "bg-surface-subtle border-surface-border"
                          }`}
                        >
                          <Text
                            className={`font-medium text-xs ${
                              active ? "text-surface" : "text-obsidian"
                            }`}
                          >
                            {preset}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                ) : null}
              </View>

              <View>
                <Text className="font-medium text-sm text-obsidian mb-2">
                  {isBicycle ? "Power type" : "Fuel type"}
                </Text>
                <View className="flex-row gap-2">
                  {activeFuelOptions.map((opt) => {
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
                label={
                  isBicycle
                    ? "Delivery bag / carrier capacity (liters)"
                    : "Cargo capacity (liters)"
                }
                placeholder={isBicycle ? "e.g. 30" : "e.g. 55"}
                value={boxCapacity}
                onChangeText={(t) => setBoxCapacity(t.replace(/\D/g, ""))}
                keyboardType="number-pad"
                maxLength={isBicycle ? 3 : 5}
              />

              {isBicycle ? (
                <Pressable
                  onPress={() => setBicycleSafetyConfirmed((prev) => !prev)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: bicycleSafetyConfirmed }}
                  className={`flex-row items-start gap-3 p-3.5 rounded-xl border ${
                    bicycleSafetyConfirmed
                      ? "border-obsidian bg-surface-subtle"
                      : "border-surface-border bg-surface"
                  }`}
                >
                  <View
                    className={`w-5 h-5 mt-0.5 rounded-md border items-center justify-center ${
                      bicycleSafetyConfirmed
                        ? "bg-obsidian border-obsidian"
                        : "bg-surface border-surface-border"
                    }`}
                  >
                    {bicycleSafetyConfirmed ? (
                      <Check size={13} color="#FFFFFF" strokeWidth={2.8} />
                    ) : null}
                  </View>
                  <Text className="flex-1 font-sans text-xs text-obsidian leading-5">
                    I ride with a helmet, rear reflector or light, and a secure
                    bag/carrier to protect parcels during intra-city trips.
                  </Text>
                </Pressable>
              ) : (
                <View className="flex-row gap-3">
                  <View className="flex-1">
                    <Input
                      label="Roadworthiness expiry"
                      placeholder="YYYY-MM-DD"
                      value={roadworthinessExpiry}
                      onChangeText={(t) =>
                        setRoadworthinessExpiry(formatIsoDateInput(t))
                      }
                      keyboardType="number-pad"
                      maxLength={10}
                    />
                  </View>
                  <View className="flex-1">
                    <Input
                      label="Insurance expiry"
                      placeholder="YYYY-MM-DD"
                      value={insuranceExpiry}
                      onChangeText={(t) =>
                        setInsuranceExpiry(formatIsoDateInput(t))
                      }
                      keyboardType="number-pad"
                      maxLength={10}
                    />
                  </View>
                </View>
              )}
            </View>
          ) : null}

          {/* Step 1: Single Guarantor */}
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

              <View className="p-4 rounded-2xl border border-surface-border bg-surface-subtle gap-4">
                <Text className="font-semibold text-sm text-obsidian">
                  Guarantor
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
                      maxLength={18}
                      style={styles.phoneInput}
                      className="flex-1 h-full px-4 font-sans text-[15px] text-obsidian"
                    />
                  </View>
                </View>
              </View>
            </View>
          ) : null}

          {step === 0 ? (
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