import type { UserProfile, VehicleClass } from "@/store/auth.store";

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

export function formatVehicleLabel(vehicleClass: VehicleClass): string {
  switch (vehicleClass) {
    case "MINI_VAN":
      return "Van";
    case "TRUCK":
      return "Truck";
    default:
      return "Bike";
  }
}