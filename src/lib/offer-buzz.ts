import { Platform, Vibration } from "react-native";

const BUZZ_COOLDOWN_MS = 2500;
const SEEN_OFFER_TTL_MS = 5 * 60 * 1000;

// Android: [initial delay, buzz, pause, buzz] -> crisp double-buzz
const ANDROID_OFFER_PATTERN = [0, 250, 120, 250];

const seenOfferTimestamps = new Map<string, number>();
let lastBuzzAt = 0;

function pruneExpiredOffers(now: number): void {
  for (const [id, ts] of seenOfferTimestamps) {
    if (now - ts > SEEN_OFFER_TTL_MS) {
      seenOfferTimestamps.delete(id);
    }
  }
}

function triggerDeviceBuzz(): boolean {
  try {
    if (Platform.OS === "android") {
      Vibration.vibrate(ANDROID_OFFER_PATTERN, false);
      return true;
    }
    if (Platform.OS === "ios") {
      Vibration.vibrate();
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export interface BuzzOptions {
  /** Skip offer deduplication and cooldown (e.g., manual test trigger). */
  force?: boolean;
  /** Respect a rider sound/vibration setting without branching at call sites. */
  enabled?: boolean;
}

/**
 * Mark offers already visible on initial Radar load so they don't trigger a buzz.
 */
export function seedSeenOffers(offerIds: Array<string | null | undefined>): void {
  const now = Date.now();
  pruneExpiredOffers(now);
  for (const rawId of offerIds) {
    const id = rawId?.trim();
    if (id && !seenOfferTimestamps.has(id)) {
      seenOfferTimestamps.set(id, now);
    }
  }
}

/**
 * Vibrate once for a newly broadcast offer. Returns true if the device buzzed.
 */
export function buzzForNewOffer(
  offerId?: string | null,
  options?: BuzzOptions
): boolean {
  if (options?.enabled === false) return false;

  const now = Date.now();
  pruneExpiredOffers(now);

  const normalizedId = offerId?.trim() || null;

  if (!options?.force) {
    if (normalizedId && seenOfferTimestamps.has(normalizedId)) {
      return false;
    }
    if (normalizedId) {
      seenOfferTimestamps.set(normalizedId, now);
    }
    if (now - lastBuzzAt < BUZZ_COOLDOWN_MS) {
      return false;
    }
  } else if (normalizedId) {
    seenOfferTimestamps.set(normalizedId, now);
  }

  const fired = triggerDeviceBuzz();
  if (fired) {
    lastBuzzAt = now;
  }
  return fired;
}

/**
 * Vibrate at most once for a batch/poll update containing multiple offer IDs.
 */
export function buzzForNewOffers(
  offerIds: Array<string | null | undefined>,
  options?: BuzzOptions
): boolean {
  if (options?.enabled === false) return false;

  const now = Date.now();
  pruneExpiredOffers(now);

  let foundNew = false;
  for (const rawId of offerIds) {
    const id = rawId?.trim();
    if (!id) continue;
    if (!seenOfferTimestamps.has(id)) {
      seenOfferTimestamps.set(id, now);
      foundNew = true;
    }
  }

  if (!options?.force && !foundNew) return false;
  if (!options?.force && now - lastBuzzAt < BUZZ_COOLDOWN_MS) return false;

  const fired = triggerDeviceBuzz();
  if (fired) {
    lastBuzzAt = now;
  }
  return fired;
}

export function cancelOfferBuzz(): void {
  try {
    Vibration.cancel();
  } catch {
    // Ignore on platforms/devices without vibration support
  }
}

export function resetOfferBuzzCache(): void {
  seenOfferTimestamps.clear();
  lastBuzzAt = 0;
  cancelOfferBuzz();
}