import { api } from "@/lib/api";
import type {
  BikeType,
  UserRole,
  VehicleClass,
  VehicleFuelType,
} from "@/store/auth.store";

export type NavAppPreference = "GOOGLE_MAPS" | "WAZE" | "APPLE_MAPS";

export type ChangeRequestType =
  | "LEGAL_NAME_CHANGE"
  | "VEHICLE_CHANGE"
  | "OPERATING_CITY_CHANGE"
  | "KYC_CORRECTION"
  | "OTHER";

export interface SettingsProfile {
  id: string;
  firstName: string;
  lastName: string;
  fullName: string;
  phoneNumber: string;
  email: string | null;
  role: UserRole;
  kycTier: 1 | 2;
  bvnVerified: boolean;
  cacNumber: string | null;
  profilePhotoUrl: string | null;
  createdAt: string | null;
  nameLocked: boolean;
}

export interface UserPreferences {
  pushEnabled: boolean;
  notifyOrderUpdates: boolean;
  notifyBiddingOffers: boolean;
  notifyPayments: boolean;
  notifyMarketing: boolean;
  defaultVehicleClass: VehicleClass;
  preferredNavApp: NavAppPreference;
  updatedAt: string | null;
}

export interface SettingsWallet {
  id: string;
  availableBalance: number;
  escrowBalance: number;
  currency: string;
  isFrozen: boolean;
}

export interface SettingsBankAccount {
  accountNumber: string;
  accountLast4: string;
  bankCode: string;
  bankName: string | null;
  accountName: string | null;
  nameMatch: "MATCHED" | "MISMATCH_REVIEW";
  verifiedAt: string | null;
}

export interface RiderVehicleInfo {
  id: string;
  vehicleClass: VehicleClass;
  bikeType?: BikeType | null;
  plateNumber: string | null;
  fleetTag?: string | null;
  makeModel: string;
  fuelType: VehicleFuelType | string;
  boxCapacityLiters: number;
  roadworthinessExpiry: string | null;
  insuranceExpiry: string | null;
  isBoxInspected: boolean;
}

export interface RiderSettingsInfo {
  id: string;
  kycStatus: string;
  isOnline: boolean;
  isPro: boolean;
  rating: number;
  lifetimeDeliveries: number;
  onTimeRate: number;
  goodsInTransitVerified: boolean;
  documents: {
    hasLicense: boolean;
    hasLasdri: boolean;
    hasLassra: boolean;
  };
  vehicle: RiderVehicleInfo | null;
}

export interface OpenChangeRequest {
  id: string;
  requestType: ChangeRequestType;
  status: string;
  reason: string;
  createdAt: string;
}

export interface DeletionBlocker {
  code: string;
  message: string;
}

export interface DeletionEligibility {
  canDelete: boolean;
  blockers: DeletionBlocker[];
}

export interface SettingsSnapshot {
  profile: SettingsProfile;
  preferences: UserPreferences;
  wallet: SettingsWallet | null;
  bankAccount: SettingsBankAccount | null;
  rider: RiderSettingsInfo | null;
  openChangeRequests: OpenChangeRequest[];
  deletionEligibility: DeletionEligibility;
  retainedDataNotice: string;
}

export interface CreateChangeRequestPayload {
  requestType: ChangeRequestType;
  reason: string;
  requestedDetails?: {
    firstName?: string;
    lastName?: string;
    vehicleClass?: VehicleClass;
    bikeType?: BikeType | null;
    plateNumber?: string | null;
    makeModel?: string;
    cityCode?: string;
  };
}

export async function fetchSettingsSnapshot(): Promise<SettingsSnapshot> {
  const res = await api.get("/settings/me");
  const raw = res.data?.data as SettingsSnapshot;
  return {
    ...raw,
    bankAccount: raw.bankAccount
      ? {
          ...raw.bankAccount,
          nameMatch:
            raw.bankAccount.nameMatch === "MATCHED"
              ? "MATCHED"
              : "MISMATCH_REVIEW",
        }
      : null,
  };
}

export async function updateSettingsProfile(params: {
  firstName: string;
  lastName: string;
}): Promise<SettingsProfile> {
  const res = await api.patch("/settings/profile", params);
  return res.data?.data as SettingsProfile;
}

export async function updateSettingsPreferences(
  patch: Partial<Omit<UserPreferences, "updatedAt">>
): Promise<UserPreferences> {
  const res = await api.patch("/settings/preferences", patch);
  return res.data?.data as UserPreferences;
}

export async function submitProfileChangeRequest(
  payload: CreateChangeRequestPayload
): Promise<OpenChangeRequest> {
  const res = await api.post("/settings/change-requests", payload);
  return res.data?.data as OpenChangeRequest;
}

export async function fetchDeletionEligibility(): Promise<DeletionEligibility> {
  const res = await api.get("/settings/deletion-check");
  return res.data?.data as DeletionEligibility;
}

export async function deleteUserAccount(params: {
  confirmation: "DELETE";
  reason?: string;
}): Promise<{
  deleted: boolean;
  deletedAt: string;
  retainedDataNotice: string;
}> {
  const res = await api.delete("/settings/account", { data: params });
  return res.data?.data as {
    deleted: boolean;
    deletedAt: string;
    retainedDataNotice: string;
  };
}

export async function removeSavedBankAccount(): Promise<{ removed: boolean }> {
  const res = await api.delete("/wallet/bank-account");
  return res.data?.data as { removed: boolean };
}