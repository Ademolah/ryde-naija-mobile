import { create } from "zustand";
import { api } from "../lib/api";
import { supabase } from "../lib/supabase";
import { disconnectSocket } from "../lib/socket";

export type UserRole = "SENDER" | "MERCHANT" | "RIDER" | "FLEET_OWNER" | "ADMIN";
export type VehicleClass = "BIKE" | "MINI_VAN" | "TRUCK";

export interface UserProfile {
  id: string;
  phone_number: string;
  email: string | null;
  first_name?: string;
  last_name?: string;
  full_name: string;
  role: UserRole;
  kyc_tier: 1 | 2;
  rider_profile_id?: string;
  rider_kyc_status?: string;
  vehicle_id?: string;
  vehicle_class?: VehicleClass;
  plate_number?: string;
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
  isHydrated: boolean;
  isLoading: boolean;
  fetchMe: () => Promise<UserProfile | null>;
  signOut: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  wallet: null,
  isHydrated: false,
  isLoading: false,

  fetchMe: async () => {
    set({ isLoading: true });
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      if (!sessionData.session) {
        set({ user: null, wallet: null, isHydrated: true, isLoading: false });
        return null;
      }

      const res = await api.get("/auth/me");
      const { user, wallet } = res.data.data;
      set({ user, wallet, isHydrated: true, isLoading: false });
      return user;
    } catch {
      set({ user: null, wallet: null, isHydrated: true, isLoading: false });
      return null;
    }
  },

  signOut: async () => {
    disconnectSocket();
    await supabase.auth.signOut();
    set({ user: null, wallet: null });
  },
}));