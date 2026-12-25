import type { BikeType, UserProfile, VehicleClass } from "@/store/auth.store";

export type AppRoute =
  | "/(auth)/onboarding"
  | "/(auth)/verify-nin"
  | "/(auth)/rider-onboarding"
  | "/(rider)/radar"
  | "/(fleet)/dashboard"
  | "/(sender)/home";

export function getPostAuthRoute(user: UserProfile | null): AppRoute {
  if (!user) return "/(auth)/onboarding";

  const role = String(user.role ?? "").toUpperCase();

  if (role === "RIDER") {
    if (user.kyc_tier !== 2) return "/(auth)/verify-nin";
    if (!user.rider_profile_id || !user.vehicle_class) {
      return "/(auth)/rider-onboarding";
    }
    return "/(rider)/radar";
  }

  if (role === "FLEET_OWNER") {
    if (user.kyc_tier !== 2) return "/(auth)/verify-nin";
    return "/(fleet)/dashboard";
  }

  return "/(sender)/home";
}

export function formatVehicleLabel(
  vehicleClass: VehicleClass,
  bikeType?: BikeType | null
): string {
  switch (vehicleClass) {
    case "MINI_VAN":
      return "Van";
    case "TRUCK":
      return "Truck";
    default:
      return bikeType === "BICYCLE" ? "Bicycle" : "Bike";
  }
}

export function formatVehicleIdentifier(params: {
  vehicleClass?: VehicleClass | null;
  bikeType?: BikeType | null;
  plateNumber?: string | null;
  fleetTag?: string | null;
}): string | null {
  const isBicycle =
    params.vehicleClass === "BIKE" && params.bikeType === "BICYCLE";

  if (isBicycle) {
    return params.fleetTag?.trim() || null;
  }

  return params.plateNumber?.trim() || params.fleetTag?.trim() || null;
}

export function formatCourierVehicleSummary(params: {
  vehicleClass?: VehicleClass | null;
  bikeType?: BikeType | null;
  plateNumber?: string | null;
  fleetTag?: string | null;
}): string {
  if (!params.vehicleClass) return "";
  const label = formatVehicleLabel(params.vehicleClass, params.bikeType);
  const identifier = formatVehicleIdentifier(params);
  return identifier ? `${label} (${identifier})` : label;
}