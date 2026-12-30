/**
 * elevation.ts
 *
 * Ground elevation at a panorama for the dash, from Open-Meteo's keyless
 * elevation endpoint (Copernicus GLO-90). Not a Maps call: Google's Elevation
 * API is billed per request (BILLING_SAFETY_CHECKLIST.md).
 *
 * Request policy: the model has 90 m cells, so coordinates are rounded to
 * three decimals (~110 m) and each rounded cell is asked for once a session.
 * A failure is not cached, but no request is made for a minute after one.
 */

const ELEVATION_ENDPOINT = 'https://api.open-meteo.com/v1/elevation';
const CELL_DECIMALS = 3;
const MAX_CACHED_CELLS = 500;
const FAILURE_BACKOFF_MS = 60_000;

const cache = new Map<string, number>();
const inFlight = new Map<string, Promise<number | null>>();
let quietUntil = 0;

/** Rounded cell a coordinate falls in; two panos in one cell share a lookup. */
export function elevationCellKey(lat: number, lng: number): string {
  return `${lat.toFixed(CELL_DECIMALS)},${lng.toFixed(CELL_DECIMALS)}`;
}

async function requestElevation(key: string): Promise<number | null> {
  const [lat, lng] = key.split(',');
  try {
    const res = await fetch(`${ELEVATION_ENDPOINT}?latitude=${lat}&longitude=${lng}`);
    if (!res.ok) throw new Error(`Open-Meteo elevation returned ${res.status}`);
    const metres = ((await res.json()) as { elevation?: unknown[] }).elevation?.[0];
    if (typeof metres !== 'number' || !Number.isFinite(metres)) throw new Error('Open-Meteo returned no elevation');
    if (cache.size >= MAX_CACHED_CELLS) cache.delete(cache.keys().next().value!);
    cache.set(key, metres);
    return metres;
  } catch (err) {
    quietUntil = Date.now() + FAILURE_BACKOFF_MS;
    console.warn('[elevation] Lookup failed', err);
    return null;
  }
}

/** Metres above sea level, or null when it is unknown. Never rejects. */
export function lookupElevation(lat: number, lng: number): Promise<number | null> {
  const key = elevationCellKey(lat, lng);
  const known = cache.get(key);
  if (known !== undefined) return Promise.resolve(known);
  const pending = inFlight.get(key);
  if (pending) return pending;
  if (Date.now() < quietUntil) return Promise.resolve(null);
  const request = requestElevation(key).finally(() => inFlight.delete(key));
  inFlight.set(key, request);
  return request;
}

/** Dash text for an elevation; a dash of its own while it is unknown. */
export function formatElevation(metres: number | null): string {
  // `+ 0` turns the -0 that Math.round gives for -0.4 into 0.
  return metres === null ? '—' : `${Math.round(metres) + 0} m`;
}

/** Test-only: drop the cache and the failure backoff. */
export function resetElevationForTests(): void {
  cache.clear();
  inFlight.clear();
  quietUntil = 0;
}
