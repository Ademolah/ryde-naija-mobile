import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import {
  Bike,
  Car,
  LogOut,
  Plus,
  RefreshCw,
  Truck,
  UserPlus,
  X,
} from "lucide-react-native";
import { api } from "@/lib/api";
import { formatVehicleLabel } from "@/lib/auth-routing";
import { confirmAction, toast } from "@/lib/feedback";
import { useAuthStore, type VehicleClass } from "@/store/auth.store";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";

type FuelType = "PMS" | "CNG" | "EV";

interface FleetVehicle {
  vehicleId: string;
  vehicleClass: VehicleClass;
  plateNumber: string;
  makeModel: string;
  fuelType: FuelType;
  boxCapacityLiters: number;
  isBoxInspected: boolean;
  isActive: boolean;
  roadworthinessExpiry: string;
  insuranceExpiry: string;
  rider: {
    riderProfileId: string;
    kycStatus: string;
    fullName: string;
    phoneNumber: string;
    isOnline: boolean;
    isPro: boolean;
    rating: number;
    lifetimeDeliveries: number;
  } | null;
}

const VEHICLE_OPTIONS: Array<{
  key: VehicleClass;
  label: string;
  defaultCapacity: string;
  icon: typeof Bike;
}> = [
  { key: "BIKE", label: "Bike", defaultCapacity: "55", icon: Bike },
  { key: "MINI_VAN", label: "Van", defaultCapacity: "800", icon: Car },
  { key: "TRUCK", label: "Truck", defaultCapacity: "3500", icon: Truck },
];

function getVehicleIcon(vehicleClass: VehicleClass) {
  if (vehicleClass === "MINI_VAN") return Car;
  if (vehicleClass === "TRUCK") return Truck;
  return Bike;
}

function formatIsoDateInput(raw: string): string {
  const digits = raw.replace(/\D/g, "").slice(0, 8);
  if (digits.length <= 4) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 4)}-${digits.slice(4)}`;
  return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6)}`;
}

function formatNigerianLocalPhone(raw: string): string {
  const digits = raw.replace(/\D/g, "").replace(/^0+/, "").slice(0, 10);
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)} ${digits.slice(3)}`;
  return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`;
}

function toE164Nigeria(localFormatted: string): string {
  return `+234${localFormatted.replace(/\D/g, "")}`;
}

function getExpiryTone(dateStr: string): "expired" | "soon" | "ok" {
  const today = new Date().toISOString().slice(0, 10);
  if (dateStr < today) return "expired";
  const diffDays =
    (Date.parse(`${dateStr}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) /
    86_400_000;
  return diffDays <= 30 ? "soon" : "ok";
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

export default function FleetDashboardScreen() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const signOut = useAuthStore((s) => s.signOut);

  const [vehicles, setVehicles] = useState<FleetVehicle[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [busyVehicleId, setBusyVehicleId] = useState<string | null>(null);

  // Add vehicle modal state (no default vehicle class)
  const [addOpen, setAddOpen] = useState(false);
  const [vehicleClass, setVehicleClass] = useState<VehicleClass | null>(null);
  const [plateNumber, setPlateNumber] = useState("");
  const [makeModel, setMakeModel] = useState("");
  const [fuelType, setFuelType] = useState<FuelType>("PMS");
  const [capacity, setCapacity] = useState("");
  const [roadExpiry, setRoadExpiry] = useState("");
  const [insExpiry, setInsExpiry] = useState("");
  const [riderPhoneOptional, setRiderPhoneOptional] = useState("");
  const [savingVehicle, setSavingVehicle] = useState(false);

  // Assign rider modal state
  const [assignTarget, setAssignTarget] = useState<FleetVehicle | null>(null);
  const [assignPhone, setAssignPhone] = useState("");
  const [savingAssign, setSavingAssign] = useState(false);

  const loadFleet = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    setFetchError(null);
    try {
      const res = await api.get("/fleet/vehicles");
      setVehicles((res.data?.data ?? []) as FleetVehicle[]);
    } catch (err: unknown) {
      setFetchError(extractApiError(err, "Could not load fleet vehicles."));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (user && user.kyc_tier !== 2) {
      router.replace("/(auth)/verify-nin");
      return;
    }
    void loadFleet();
  }, [user, router, loadFleet]);

  const resetAddForm = () => {
    setVehicleClass(null);
    setPlateNumber("");
    setMakeModel("");
    setFuelType("PMS");
    setCapacity("");
    setRoadExpiry("");
    setInsExpiry("");
    setRiderPhoneOptional("");
  };

  const handleAddVehicle = async () => {
    if (!vehicleClass) {
      toast.warning("Select vehicle type", "Choose Bike, Van, or Truck.");
      return;
    }
    if (plateNumber.trim().length < 5 || makeModel.trim().length < 2) {
      toast.warning("Missing details", "Enter plate number and make/model.");
      return;
    }
    const capNum = Number(capacity);
    if (!Number.isInteger(capNum) || capNum < 20 || capNum > 10000) {
      toast.warning("Invalid capacity", "Enter capacity between 20 and 10,000 liters.");
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(roadExpiry) || !/^\d{4}-\d{2}-\d{2}$/.test(insExpiry)) {
      toast.warning("Invalid expiry dates", "Use YYYY-MM-DD for both dates.");
      return;
    }

    const optDigits = riderPhoneOptional.replace(/\D/g, "");
    if (optDigits.length > 0 && optDigits.length !== 10) {
      toast.warning("Invalid rider phone", "Enter 10 digits after +234, or leave blank.");
      return;
    }

    setSavingVehicle(true);
    try {
      await api.post("/fleet/vehicles", {
        vehicleClass,
        plateNumber: plateNumber.trim().toUpperCase(),
        makeModel: makeModel.trim(),
        fuelType,
        boxCapacityLiters: capNum,
        roadworthinessExpiry: roadExpiry,
        insuranceExpiry: insExpiry,
        riderPhoneNumber: optDigits.length === 10 ? toE164Nigeria(riderPhoneOptional) : undefined,
      });

      toast.success("Vehicle added", `${plateNumber.trim().toUpperCase()} is now in your fleet.`);
      setAddOpen(false);
      resetAddForm();
      await loadFleet();
    } catch (err: unknown) {
      toast.error("Could not add vehicle", extractApiError(err, "Please check details and retry."));
    } finally {
      setSavingVehicle(false);
    }
  };

  const handleToggleActive = async (vehicle: FleetVehicle, next: boolean) => {
    setBusyVehicleId(vehicle.vehicleId);
    try {
      await api.patch(`/fleet/vehicles/${vehicle.vehicleId}/status`, { isActive: next });
      setVehicles((prev) =>
        prev.map((v) => (v.vehicleId === vehicle.vehicleId ? { ...v, isActive: next } : v))
      );
    } catch (err: unknown) {
      toast.error("Status update failed", extractApiError(err, "Try again."));
    } finally {
      setBusyVehicleId(null);
    }
  };

  const handleSaveAssignment = async (unassign = false) => {
    if (!assignTarget) return;

    const digits = assignPhone.replace(/\D/g, "");
    if (!unassign && digits.length !== 10) {
      toast.warning("Invalid phone number", "Enter 10 digits after +234.");
      return;
    }

    setSavingAssign(true);
    try {
      await api.patch(`/fleet/vehicles/${assignTarget.vehicleId}/assign`, {
        riderPhoneNumber: unassign ? null : toE164Nigeria(assignPhone),
      });
      toast.success(
        unassign ? "Rider unassigned" : "Rider assigned",
        unassign
          ? `${assignTarget.plateNumber} is now unassigned.`
          : `Linked rider to ${assignTarget.plateNumber}.`
      );
      setAssignTarget(null);
      setAssignPhone("");
      await loadFleet();
    } catch (err: unknown) {
      toast.error("Assignment failed", extractApiError(err, "Could not update rider."));
    } finally {
      setSavingAssign(false);
    }
  };

  const handleSignOut = async () => {
    const result = await confirmAction({
      title: "Sign out?",
      message: "You can sign back in anytime to manage your fleet.",
      confirmLabel: "Sign out",
      cancelLabel: "Cancel",
      tone: "danger",
    });
    if (!result.confirmed) return;

    await signOut();
    router.replace("/(auth)/onboarding");
  };

  const onlineCount = vehicles.filter((v) => v.rider?.isOnline).length;
  const unassignedCount = vehicles.filter((v) => !v.rider).length;

  return (
    <SafeAreaView className="flex-1 bg-surface">
      <ScrollView
        showsVerticalScrollIndicator={false}
        className="px-5 pt-3"
        contentContainerStyle={{ paddingBottom: 40 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void loadFleet(true)}
            tintColor="#059669"
            colors={["#059669"]}
          />
        }
      >
        {/* Header */}
        <View className="flex-row items-center justify-between mb-6">
          <View>
            <Text className="font-sans text-[11px] uppercase tracking-widest text-slate-secondary">
              Fleet Portal
            </Text>
            <Text className="font-bold text-2xl tracking-tight text-obsidian mt-0.5">
              {user?.first_name ?? user?.full_name?.split(" ")[0] ?? "Fleet"}
            </Text>
          </View>
          <Pressable
            onPress={() => void handleSignOut()}
            hitSlop={10}
            className="w-10 h-10 rounded-full border border-surface-border items-center justify-center bg-surface-subtle"
          >
            <LogOut size={16} color="#0B0F19" strokeWidth={1.8} />
          </Pressable>
        </View>

        {/* Summary Strip */}
        <View style={styles.summaryRow} className="mb-6">
          <View className="flex-1 p-3.5">
            <Text style={styles.tabular} className="font-bold text-xl text-obsidian">
              {vehicles.length}
            </Text>
            <Text className="font-sans text-[11px] text-slate-secondary mt-0.5">
              Vehicles
            </Text>
          </View>
          <View style={styles.summaryDivider} />
          <View className="flex-1 p-3.5">
            <Text style={styles.tabular} className="font-bold text-xl text-emerald-dark">
              {onlineCount}
            </Text>
            <Text className="font-sans text-[11px] text-slate-secondary mt-0.5">
              Online now
            </Text>
          </View>
          <View style={styles.summaryDivider} />
          <View className="flex-1 p-3.5">
            <Text style={styles.tabular} className="font-bold text-xl text-obsidian">
              {unassignedCount}
            </Text>
            <Text className="font-sans text-[11px] text-slate-secondary mt-0.5">
              Unassigned
            </Text>
          </View>
        </View>

        {/* Primary Action */}
        <Pressable
          onPress={() => setAddOpen(true)}
          className="flex-row items-center justify-between h-13 px-5 py-3.5 rounded-2xl bg-obsidian mb-6 active:opacity-90"
        >
          <Text className="font-bold text-[15px] text-surface">
            Add vehicle to fleet
          </Text>
          <Plus size={19} color="#FFFFFF" strokeWidth={2.2} />
        </Pressable>

        {/* Vehicle Ledger */}
        <Text className="font-semibold text-[11px] uppercase tracking-widest text-slate-secondary mb-2.5">
          Registered fleet
        </Text>

        {loading ? (
          <View className="py-12 items-center">
            <ActivityIndicator color="#0B0F19" />
          </View>
        ) : fetchError ? (
          <View style={styles.ledgerFrame} className="p-6 items-center">
            <Text className="font-semibold text-sm text-obsidian">{fetchError}</Text>
            <Pressable
              onPress={() => void loadFleet(true)}
              className="mt-4 flex-row items-center gap-2 px-4 h-10 rounded-xl border border-surface-border bg-surface-subtle"
            >
              <RefreshCw size={13} color="#0B0F19" />
              <Text className="font-semibold text-xs text-obsidian">Retry</Text>
            </Pressable>
          </View>
        ) : vehicles.length === 0 ? (
          <View style={styles.ledgerFrame} className="p-7 items-center">
            <Truck size={22} color="#94A3B8" strokeWidth={1.6} />
            <Text className="font-semibold text-sm text-obsidian mt-3">
              No fleet vehicles yet
            </Text>
            <Text className="font-sans text-xs text-slate-secondary text-center mt-1 leading-5">
              Add your bikes, vans, or trucks and assign verified Senddly riders.
            </Text>
          </View>
        ) : (
          <View style={styles.ledgerFrame}>
            {vehicles.map((v, idx) => {
              const Icon = getVehicleIcon(v.vehicleClass);
              const roadTone = getExpiryTone(v.roadworthinessExpiry);
              const insTone = getExpiryTone(v.insuranceExpiry);
              const isLast = idx === vehicles.length - 1;

              return (
                <View
                  key={v.vehicleId}
                  style={!isLast ? styles.ledgerDivider : undefined}
                  className="p-4 gap-3"
                >
                  {/* Top line: Icon, Model, Plate, Active toggle */}
                  <View className="flex-row items-center justify-between gap-3">
                    <View className="flex-row items-center gap-3 flex-1">
                      <View className="w-10 h-10 rounded-xl bg-surface-subtle border border-surface-border items-center justify-center">
                        <Icon size={18} color="#0B0F19" strokeWidth={1.8} />
                      </View>
                      <View className="flex-1">
                        <View className="flex-row items-center gap-2">
                          <Text
                            numberOfLines={1}
                            className="font-semibold text-[14px] text-obsidian flex-shrink"
                          >
                            {v.makeModel}
                          </Text>
                          <Text className="font-medium text-[11px] text-slate-secondary">
                            {formatVehicleLabel(v.vehicleClass)}
                          </Text>
                        </View>
                        <Text
                          style={styles.tabular}
                          className="font-sans text-xs text-slate-secondary mt-0.5"
                        >
                          {v.plateNumber} · {v.fuelType} · {v.boxCapacityLiters}L
                        </Text>
                      </View>
                    </View>

                    <Switch
                      value={v.isActive}
                      disabled={busyVehicleId === v.vehicleId}
                      onValueChange={(next) => void handleToggleActive(v, next)}
                      trackColor={{ false: "#CBD5E1", true: "#059669" }}
                      thumbColor="#FFFFFF"
                    />
                  </View>

                  {/* Rider Strip */}
                  <View className="flex-row items-center justify-between px-3 py-2.5 rounded-xl bg-surface-subtle border border-surface-border">
                    {v.rider ? (
                      <View className="flex-1 pr-2">
                        <View className="flex-row items-center gap-1.5">
                          <View
                            style={{
                              width: 7,
                              height: 7,
                              borderRadius: 4,
                              backgroundColor: v.rider.isOnline ? "#059669" : "#94A3B8",
                            }}
                          />
                          <Text className="font-semibold text-[13px] text-obsidian">
                            {v.rider.fullName}
                          </Text>
                          <Text className="font-sans text-[11px] text-slate-secondary">
                            {v.rider.isOnline ? "Online" : "Offline"}
                          </Text>
                        </View>
                        <Text
                          style={styles.tabular}
                          className="font-sans text-[11px] text-slate-secondary mt-0.5"
                        >
                          {v.rider.phoneNumber} · {v.rider.lifetimeDeliveries} trips
                        </Text>
                      </View>
                    ) : (
                      <Text className="font-sans text-xs text-slate-secondary">
                        No rider assigned
                      </Text>
                    )}

                    <Pressable
                      onPress={() => {
                        setAssignTarget(v);
                        setAssignPhone("");
                      }}
                      className="flex-row items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface border border-surface-border"
                    >
                      <UserPlus size={13} color="#0B0F19" />
                      <Text className="font-semibold text-xs text-obsidian">
                        {v.rider ? "Change" : "Assign"}
                      </Text>
                    </Pressable>
                  </View>

                  {/* Compliance dates */}
                  <View className="flex-row items-center gap-4">
                    <Text
                      style={styles.tabular}
                      className={`font-sans text-[11px] ${
                        roadTone === "expired"
                          ? "text-red-600"
                          : roadTone === "soon"
                            ? "text-amber-700"
                            : "text-slate-secondary"
                      }`}
                    >
                      Roadworthiness: {v.roadworthinessExpiry}
                    </Text>
                    <Text
                      style={styles.tabular}
                      className={`font-sans text-[11px] ${
                        insTone === "expired"
                          ? "text-red-600"
                          : insTone === "soon"
                            ? "text-amber-700"
                            : "text-slate-secondary"
                      }`}
                    >
                      Insurance: {v.insuranceExpiry}
                    </Text>
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>

      {/* Add Vehicle Modal */}
      <Modal
        visible={addOpen}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setAddOpen(false)}
      >
        <SafeAreaView className="flex-1 bg-surface">
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : undefined}
            className="flex-1"
          >
            <View className="flex-row items-center justify-between px-6 py-4 border-b border-surface-border">
              <Text className="font-bold text-lg text-obsidian">Add vehicle</Text>
              <Pressable onPress={() => setAddOpen(false)} hitSlop={10}>
                <X size={20} color="#0B0F19" />
              </Pressable>
            </View>

            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingBottom: 36 }}
              className="px-6 pt-5"
            >
              <View className="gap-4 mb-7">
                <View>
                  <Text className="font-medium text-sm text-obsidian mb-2">
                    Vehicle class
                  </Text>
                  <View className="flex-row gap-2">
                    {VEHICLE_OPTIONS.map((opt) => {
                      const Icon = opt.icon;
                      const selected = vehicleClass === opt.key;
                      return (
                        <Pressable
                          key={opt.key}
                          onPress={() => {
                            setVehicleClass(opt.key);
                            if (!capacity || ["55", "800", "3500"].includes(capacity)) {
                              setCapacity(opt.defaultCapacity);
                            }
                          }}
                          className={`flex-1 py-3 rounded-xl border items-center gap-1.5 ${
                            selected
                              ? "bg-obsidian border-obsidian"
                              : "bg-surface border-surface-border"
                          }`}
                        >
                          <Icon size={17} color={selected ? "#FFFFFF" : "#0B0F19"} />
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
                  label="Plate number"
                  placeholder="e.g. LND-204AA"
                  value={plateNumber}
                  onChangeText={(t) => setPlateNumber(t.toUpperCase())}
                  autoCapitalize="characters"
                />

                <Input
                  label="Make & model"
                  placeholder="e.g. Bajaj Boxer 150"
                  value={makeModel}
                  onChangeText={setMakeModel}
                />

                <View className="flex-row gap-2">
                  {(["PMS", "CNG", "EV"] as const).map((f) => (
                    <Pressable
                      key={f}
                      onPress={() => setFuelType(f)}
                      className={`flex-1 h-10 rounded-lg border items-center justify-center ${
                        fuelType === f
                          ? "bg-obsidian border-obsidian"
                          : "bg-surface-subtle border-surface-border"
                      }`}
                    >
                      <Text
                        className={`font-semibold text-xs ${
                          fuelType === f ? "text-surface" : "text-obsidian"
                        }`}
                      >
                        {f}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                <Input
                  label="Cargo capacity (liters)"
                  placeholder="e.g. 55"
                  value={capacity}
                  onChangeText={(t) => setCapacity(t.replace(/\D/g, ""))}
                  keyboardType="number-pad"
                />

                <View className="flex-row gap-3">
                  <View className="flex-1">
                    <Input
                      label="Roadworthiness expiry"
                      placeholder="YYYY-MM-DD"
                      value={roadExpiry}
                      onChangeText={(t) => setRoadExpiry(formatIsoDateInput(t))}
                      keyboardType="number-pad"
                      maxLength={10}
                    />
                  </View>
                  <View className="flex-1">
                    <Input
                      label="Insurance expiry"
                      placeholder="YYYY-MM-DD"
                      value={insExpiry}
                      onChangeText={(t) => setInsExpiry(formatIsoDateInput(t))}
                      keyboardType="number-pad"
                      maxLength={10}
                    />
                  </View>
                </View>

                <View>
                  <Text className="font-medium text-sm text-obsidian mb-2">
                    Assign rider phone (optional)
                  </Text>
                  <View style={styles.phoneWrap}>
                    <View style={styles.phonePrefix}>
                      <Text className="font-semibold text-[15px] text-obsidian">
                        +234
                      </Text>
                    </View>
                    <TextInput
                      value={riderPhoneOptional}
                      onChangeText={(t) =>
                        setRiderPhoneOptional(formatNigerianLocalPhone(t))
                      }
                      placeholder="801 234 5678"
                      placeholderTextColor="#94A3B8"
                      keyboardType="phone-pad"
                      maxLength={12}
                      className="flex-1 h-full px-4 font-sans text-[15px] text-obsidian"
                    />
                  </View>
                </View>
              </View>

              <Button
                label="Save vehicle"
                loading={savingVehicle}
                onPress={() => void handleAddVehicle()}
              />
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>

      {/* Assign Rider Modal */}
      <Modal
        visible={Boolean(assignTarget)}
        transparent
        animationType="fade"
        onRequestClose={() => setAssignTarget(null)}
      >
        <View className="flex-1 bg-black/50 justify-end">
          <View className="bg-surface rounded-t-3xl px-6 pt-5 pb-8 gap-4">
            <View className="flex-row items-center justify-between">
              <View>
                <Text className="font-bold text-lg text-obsidian">
                  Assign rider
                </Text>
                <Text className="font-sans text-xs text-slate-secondary mt-0.5">
                  {assignTarget?.makeModel} · {assignTarget?.plateNumber}
                </Text>
              </View>
              <Pressable onPress={() => setAssignTarget(null)} hitSlop={10}>
                <X size={20} color="#0B0F19" />
              </Pressable>
            </View>

            <View>
              <Text className="font-medium text-sm text-obsidian mb-2">
                Verified rider phone number
              </Text>
              <View style={styles.phoneWrap}>
                <View style={styles.phonePrefix}>
                  <Text className="font-semibold text-[15px] text-obsidian">
                    +234
                  </Text>
                </View>
                <TextInput
                  value={assignPhone}
                  onChangeText={(t) => setAssignPhone(formatNigerianLocalPhone(t))}
                  placeholder="801 234 5678"
                  placeholderTextColor="#94A3B8"
                  keyboardType="phone-pad"
                  maxLength={12}
                  className="flex-1 h-full px-4 font-sans text-[15px] text-obsidian"
                />
              </View>
              <Text className="font-sans text-xs text-slate-secondary mt-1.5">
                Rider must have completed NIN verification and license onboarding.
              </Text>
            </View>

            <Button
              label="Assign rider"
              loading={savingAssign}
              onPress={() => void handleSaveAssignment(false)}
            />

            {assignTarget?.rider ? (
              <Button
                label="Unassign current rider"
                variant="secondary"
                disabled={savingAssign}
                onPress={() => void handleSaveAssignment(true)}
              />
            ) : null}
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  tabular: {
    fontVariant: ["tabular-nums"],
  },
  summaryRow: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    backgroundColor: "#F8FAFC",
  },
  summaryDivider: {
    width: StyleSheet.hairlineWidth,
    height: 36,
    backgroundColor: "#E2E8F0",
  },
  ledgerFrame: {
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 16,
    backgroundColor: "#FFFFFF",
    overflow: "hidden",
  },
  ledgerDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#E2E8F0",
  },
  phoneWrap: {
    flexDirection: "row",
    alignItems: "center",
    height: 52,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    backgroundColor: "#F8FAFC",
    overflow: "hidden",
  },
  phonePrefix: {
    height: "100%",
    paddingHorizontal: 14,
    borderRightWidth: 1,
    borderRightColor: "#E2E8F0",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#FFFFFF",
  },
});