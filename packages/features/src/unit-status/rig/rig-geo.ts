/**
 * TCFD rig board: pure helpers for its map and top strip (route line parsing, distances, display text, camera bounds,
 * when to ask the server for a fresh route, tile sizing). No React or native code here.
 */

export type LngLat = [number, number];

export interface RouteOrigin {
  callId: string;
  latitude: number;
  longitude: number;
  requestedAt: number;
}

/** Ask for a new route at most this often while the rig is moving... */
export const ROUTE_REFRESH_MS = 60 * 1000;
/** ...and only once it has moved this far from where the current route started. */
export const ROUTE_REFRESH_METERS = 150;
/** After a failed request, wait this long before trying again. */
export const ROUTE_RETRY_MS = 30 * 1000;

const EARTH_RADIUS_METERS = 6371008.8;
const METERS_PER_MILE = 1609.344;

const toRadians = (degrees: number): number => (degrees * Math.PI) / 180;

export const isValidLatLng = (latitude: number | null | undefined, longitude: number | null | undefined): boolean =>
  typeof latitude === 'number' &&
  typeof longitude === 'number' &&
  Number.isFinite(latitude) &&
  Number.isFinite(longitude) &&
  Math.abs(latitude) <= 90 &&
  Math.abs(longitude) <= 180 &&
  !(latitude === 0 && longitude === 0);

/** Great-circle distance in meters. */
export const distanceMeters = (fromLat: number, fromLng: number, toLat: number, toLng: number): number => {
  const dLat = toRadians(toLat - fromLat);
  const dLng = toRadians(toLng - fromLng);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRadians(fromLat)) * Math.cos(toRadians(toLat)) * Math.sin(dLng / 2) ** 2;

  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(a)));
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/** The coordinates of the server's GeoJSON LineString (a string or an object), or null if unusable. */
export const parseRouteLine = (geometry: unknown): LngLat[] | null => {
  let value: unknown = geometry;

  if (typeof value === 'string') {
    if (!value.trim()) return null;

    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }

  if (!isRecord(value)) return null;

  if (value.type === 'Feature') return parseRouteLine(value.geometry);

  if (value.type !== 'LineString' || !Array.isArray(value.coordinates)) return null;
  const points: LngLat[] = [];

  for (const point of value.coordinates) {
    if (Array.isArray(point) && point.length >= 2) {
      const lng = Number(point[0]);
      const lat = Number(point[1]);

      if (isValidLatLng(lat, lng)) points.push([lng, lat]);
    }
  }

  return points.length >= 2 ? points : null;
};

/** "0.3 mi", "2.4 mi", "12 mi"; short hops in feet. */
export const formatDistance = (meters: number): string => {
  if (!Number.isFinite(meters) || meters < 0) return '';
  const miles = meters / METERS_PER_MILE;

  if (miles < 0.1) return `${Math.max(50, Math.round((meters * 3.28084) / 50) * 50)} ft`;

  if (miles < 10) return `${(Math.round(miles * 10) / 10).toFixed(1)} mi`;

  return `${Math.round(miles)} mi`;
};

/** "1 min", "14 min", "1 h 5 min" (rounded up so the rig is never later than shown). */
export const formatDuration = (seconds: number): string => {
  if (!Number.isFinite(seconds) || seconds < 0) return '';
  const minutes = Math.max(1, Math.ceil(seconds / 60));

  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;

  return rest ? `${hours} h ${rest} min` : `${hours} h`;
};

const twoDigits = (value: number): string => value.toString().padStart(2, '0');

/** 24-hour clock time, e.g. "14:07". */
export const formatClock = (ms: number): string => {
  const date = new Date(ms);

  return `${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}`;
};

/** Clock time of arrival `seconds` from `nowMs`. */
export const formatArrival = (nowMs: number, seconds: number): string => (Number.isFinite(seconds) && seconds >= 0 ? formatClock(nowMs + seconds * 1000) : '');

/** "12 min", "1 h 5 min" since `fromMs`. */
export const formatElapsed = (fromMs: number, nowMs: number): string => {
  const totalMinutes = Math.max(0, Math.floor((nowMs - fromMs) / 60000));

  if (totalMinutes < 60) return `${totalMinutes} min`;

  return `${Math.floor(totalMinutes / 60)} h ${totalMinutes % 60} min`;
};

/** North-east and south-west corners around every point, or null for fewer than two distinct points. */
export const boundsOf = (points: readonly LngLat[]): { ne: LngLat; sw: LngLat } | null => {
  if (points.length < 2) return null;
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;

  for (const [lng, lat] of points) {
    minLng = Math.min(minLng, lng);
    maxLng = Math.max(maxLng, lng);
    minLat = Math.min(minLat, lat);
    maxLat = Math.max(maxLat, lat);
  }

  if (maxLng - minLng < 1e-6 && maxLat - minLat < 1e-6) return null;

  return { ne: [maxLng, maxLat], sw: [minLng, minLat] };
};

/**
 * Whether to ask the server for a route now: for a new call, after a failure once the retry wait has passed, or once
 * the rig has driven far enough from where the current route started. The server's straight-line estimate means its
 * router didn't answer, so that is asked again too, moving or not. With a road route a parked rig never asks again.
 */
export const shouldRequestRoute = (args: {
  callId: string | null;
  latitude: number | null;
  longitude: number | null;
  nowMs: number;
  current: (RouteOrigin & { isEstimate?: boolean }) | null;
  lastFailureAt: number | null;
  inFlight: boolean;
}): boolean => {
  const { callId, latitude, longitude, nowMs, current, lastFailureAt, inFlight } = args;

  if (inFlight || !callId || latitude === null || longitude === null || !isValidLatLng(latitude, longitude)) return false;

  if (lastFailureAt !== null && nowMs - lastFailureAt < ROUTE_RETRY_MS) return false;

  if (!current || current.callId !== callId) return true;

  if (current.isEstimate) return nowMs - current.requestedAt >= ROUTE_RETRY_MS;

  if (nowMs - current.requestedAt < ROUTE_REFRESH_MS) return false;

  return distanceMeters(current.latitude, current.longitude, latitude, longitude) >= ROUTE_REFRESH_METERS;
};

/** Columns for the narrower tile column beside the map (sized for the ZX70's 7-inch screen). */
export const columnsBesideMap = (count: number): number => {
  // The G2 leaves about 290 dp of height for tiles: three rows are the most that stay glove-sized.
  if (count <= 3) return 1;

  return count <= 6 ? 2 : 3;
};

/** More statuses than this (say, with all statuses shown) don't fit beside the map; the tiles take the whole board. */
export const MAX_TILES_BESIDE_MAP = 8;

/** Columns when the tiles have the whole board. */
export const columnsFor = (count: number): number => {
  if (count <= 2) return Math.max(count, 1);

  if (count <= 4) return 2;

  if (count <= 6) return 3;

  if (count <= 12) return 4;

  return 5;
};

/** Columns with the tablet upright: two keep the names readable; three only for a long list. */
export const columnsUpright = (count: number): number => {
  if (count <= 2) return 1;

  return count <= 10 ? 2 : 3;
};

/**
 * Font size that fits a status name on one line or two of a tile, whichever comes out larger. Computed here instead of
 * adjustsFontSizeToFit, which on Android can shrink a re-rendered tile's text to nothing.
 */
export const tileFontSizeFor = (text: string, tileWidth: number, tileHeight: number, isCurrent: boolean): number => {
  const words = text.toUpperCase().split(/\s+/).filter(Boolean);
  const longestWord = words.reduce((max, word) => Math.max(max, word.length), 1);
  // Bold capitals run about 0.74 em wide; the 6 px border on each side and a little padding come off first.
  const sizeForChars = (chars: number): number => Math.max(0, tileWidth - 28) / (Math.max(chars, 4) * 0.74);
  const oneLine = Math.min(sizeForChars(text.length), tileHeight * 0.3);
  // The name is centred: on the current tile the CURRENT line's height (about 21 dp) stays clear above and below it.
  const reserved = isCurrent ? 54 : 28;
  const twoLines = words.length > 1 ? Math.min(sizeForChars(Math.max(longestWord, Math.ceil(text.length / 2))), (tileHeight - reserved) / 2.3) : 0;

  return Math.max(16, Math.min(40, Math.max(oneLine, twoLines)));
};

export type GpsHealth = 'good' | 'stale' | 'none';
