import { distanceInMeters } from './geo';
import type { LocationFix } from './types';

/**
 * TCFD (Mjsff4 fork): throws away false GPS jumps. Parked indoors on a weak signal, the ZX70 G2's GPS chip once reported
 * a spot 5 miles away with 5 m accuracy, 17 s after a good Wi-Fi position; dispatch would have seen the rig there. A fix
 * the rig could not have driven to in the time is held back, unless later fixes keep agreeing with it for a minute (then
 * the old position was the wrong one).
 */
export const MAX_PLAUSIBLE_SPEED_MPS = 70;
export const JUMP_CONFIRM_MS = 60_000;
export const JUMP_CONFIRM_FIXES = 4;
/** Shorter moves are never questioned: Wi-Fi and GPS positions differ by this much. */
const MIN_JUMP_METERS = 500;

interface Suspect {
  latest: LocationFix;
  firstAt: number;
  count: number;
}

let accepted: LocationFix | null = null;
let suspect: Suspect | null = null;

const isReachable = (from: LocationFix, to: LocationFix): boolean => {
  const slack = (from.coords.accuracy ?? 0) + (to.coords.accuracy ?? 0) + MIN_JUMP_METERS;
  const seconds = Math.abs(to.timestamp - from.timestamp) / 1000;

  return distanceInMeters(from.coords, to.coords) <= slack + seconds * MAX_PLAUSIBLE_SPEED_MPS;
};

/** False for a jump the device cannot have made. Call it once per new fix, not for re-reported ones. */
export const acceptFix = (fix: LocationFix): boolean => {
  if (!accepted || isReachable(accepted, fix)) {
    // An older cached fix must not become what the next one is measured from.
    if (!accepted || fix.timestamp >= accepted.timestamp) accepted = fix;
    suspect = null;

    return true;
  }

  if (!suspect || !isReachable(suspect.latest, fix)) {
    suspect = { latest: fix, firstAt: fix.timestamp, count: 1 };

    return false;
  }

  if (fix.timestamp > suspect.latest.timestamp) suspect = { latest: fix, firstAt: suspect.firstAt, count: suspect.count + 1 };

  if (suspect.count < JUMP_CONFIRM_FIXES || fix.timestamp - suspect.firstAt < JUMP_CONFIRM_MS) return false;
  accepted = fix;
  suspect = null;

  return true;
};

/** Sign-out and tests: forget what came before. */
export const resetFixCheck = (): void => {
  accepted = null;
  suspect = null;
};
