import { create } from "zustand";

export interface ActiveRiderTrip {
  id: string;
  trackingCode: string | null;
  status: string;
  pickupAddress: string | null;
  dropoffAddress: string | null;
  recipientName: string | null;
  deliveryFeeNgn: number | null;
  updatedAt: string | null;
}

export const ACTIVE_RIDER_STATUSES = [
  "ASSIGNED",
  "RIDER_AT_PICKUP",
  "PICKED_UP",
  "IN_TRANSIT",
  "RIDER_AT_DROPOFF",
] as const;

const ACTIVE_STATUS_SET = new Set<string>(ACTIVE_RIDER_STATUSES);

export function isActiveRiderStatus(status: string): boolean {
  return ACTIVE_STATUS_SET.has(status);
}

function sortTrips(trips: ActiveRiderTrip[]): ActiveRiderTrip[] {
  return [...trips].sort((a, b) => {
    const tA = a.updatedAt ? Date.parse(a.updatedAt) || 0 : 0;
    const tB = b.updatedAt ? Date.parse(b.updatedAt) || 0 : 0;
    if (tB !== tA) return tB - tA;
    return b.id.localeCompare(a.id);
  });
}

interface ActiveTripState {
  trips: ActiveRiderTrip[];
  setTrips: (trips: ActiveRiderTrip[]) => void;
  upsertTrip: (trip: ActiveRiderTrip) => void;
  updateTripStatus: (deliveryId: string, status: string) => void;
  removeTrip: (deliveryId: string) => void;
  clearTrips: () => void;
}

export const useActiveTripStore = create<ActiveTripState>((set) => ({
  trips: [],

  setTrips: (trips) =>
    set({
      trips: sortTrips(trips.filter((t) => isActiveRiderStatus(t.status))),
    }),

  upsertTrip: (trip) =>
    set((state) => {
      if (!isActiveRiderStatus(trip.status)) {
        return { trips: state.trips.filter((t) => t.id !== trip.id) };
      }

      const existing = state.trips.find((t) => t.id === trip.id);
      const next = existing
        ? state.trips.map((t) =>
            t.id === trip.id
              ? {
                  ...t,
                  ...trip,
                  trackingCode: trip.trackingCode ?? t.trackingCode,
                  pickupAddress: trip.pickupAddress ?? t.pickupAddress,
                  dropoffAddress: trip.dropoffAddress ?? t.dropoffAddress,
                  recipientName: trip.recipientName ?? t.recipientName,
                  deliveryFeeNgn: trip.deliveryFeeNgn ?? t.deliveryFeeNgn,
                  updatedAt: trip.updatedAt ?? new Date().toISOString(),
                }
              : t
          )
        : [
            ...state.trips,
            { ...trip, updatedAt: trip.updatedAt ?? new Date().toISOString() },
          ];

      return { trips: sortTrips(next) };
    }),

  updateTripStatus: (deliveryId, status) =>
    set((state) => {
      if (!isActiveRiderStatus(status)) {
        return { trips: state.trips.filter((t) => t.id !== deliveryId) };
      }
      return {
        trips: sortTrips(
          state.trips.map((t) =>
            t.id === deliveryId
              ? { ...t, status, updatedAt: new Date().toISOString() }
              : t
          )
        ),
      };
    }),

  removeTrip: (deliveryId) =>
    set((state) => ({
      trips: state.trips.filter((t) => t.id !== deliveryId),
    })),

  clearTrips: () => set({ trips: [] }),
}));