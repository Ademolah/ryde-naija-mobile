import { create } from "zustand";
import { api } from "../lib/api";
import { supabase } from "../lib/supabase";
import { disconnectSocket } from "../lib/socket";
import type { UserPreferences } from "../lib/settings-api";

export type UserRole = "SENDER" | "MERCHANT" | "RIDER" | "FLEET_OWNER" | "ADMIN";
export type VehicleClass = "BIKE" | "MINI_VAN" | "TRUCK";
export type BikeType = "MOTORCYCLE" | "BICYCLE";
export type VehicleFuelType = "PMS" | "CNG" | "EV" | "PEDAL";

export interface UserProfile {
  id: string;
  phone_number: string;
  email: string | null;
  first_name?: string;
  last_name?: string;
  full_name: string;
  role: UserRole;
  kyc_tier: 1 | 2;
  bvn_verified?: boolean;
  cac_number?: string | null;
  profile_photo_url?: string | null;
  created_at?: string;
  rider_profile_id?: string;
  rider_kyc_status?: string;
  vehicle_id?: string;
  vehicle_class?: VehicleClass;
  bike_type?: BikeType | null;
  vehicle_fuel_type?: VehicleFuelType;
  plate_number?: string | null;
  fleet_tag?: string | null;
  vehicle_make_model?: string;
}

export interface WalletSummary {
  id: string;
  available_balance: number;
  escrow_balance: number;
  currency: string;
  is_frozen: boolean;
}

interface AuthState {
  user: UserProfile | null;
  wallet: WalletSummary | null;
  preferences: UserPreferences | null;
  isHydrated: boolean;
  isLoading: boolean;
  fetchMe: () => Promise<UserProfile | null>;
  patchUser: (patch: Partial<UserProfile>) => void;
  setPreferences: (prefs: UserPreferences | null) => void;
  signOut: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  wallet: null,
  preferences: null,
  isHydrated: false,
  isLoading: false,

  fetchMe: async () => {
    set({ isLoading: true });
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      if (!sessionData.session) {
        set({
          user: null,
          wallet: null,
          preferences: null,
          isHydrated: true,
          isLoading: false,
        });
        return null;
      }

      const res = await api.get("/auth/me");
      const { user, wallet } = res.data.data;
      set({ user, wallet, isHydrated: true, isLoading: false });
      return user;
    } catch {
      set({
        user: null,
        wallet: null,
        preferences: null,
        isHydrated: true,
        isLoading: false,
      });
      return null;
    }
  },

  patchUser: (patch) =>
    set((state) => ({
      user: state.user ? { ...state.user, ...patch } : state.user,
    })),

  setPreferences: (preferences) => set({ preferences }),

  signOut: async () => {
    disconnectSocket();
    await supabase.auth.signOut();
    set({ user: null, wallet: null, preferences: null });
  },
}));