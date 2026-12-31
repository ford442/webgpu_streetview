import { useEffect, useRef } from 'react';
import { setCarWeatherText } from '../../car';
import { CONDITIONS_REFRESH_MS, DASH_CONDITIONS_POLICY, fetchLiveConditions, formatDashConditions, shouldFetchConditions } from '../../services/conditions/openMeteo';
import { createStore, useLiveConditions, useStore } from '../../state';
import type { LiveConditions } from '../../types/conditions';
import { haversineMeters } from '../../wasm/navigation';

/** How often a parked car re-checks the request policy. */
const POLICY_TICK_MS = 15_000;
/** Conditions from further away than this are another place's weather. */
const SHOW_WITHIN_M = 25_000;
/** After a failed request, ask again this much later instead of a whole refresh. */
const RETRY_AFTER_MS = 60_000;

// For the session, not the cabin: leaving and re-entering car mode must not buy a request.
const ownConditions = createStore<LiveConditions | null>(null);
let lastFetch: { lat: number; lng: number; at: number } | null = null;
let inFlight = false;

/**
 * The real weather at the panorama on the dash, whatever the weather effects
 * are set to. With Live conditions on, their driver is already asking, so this
 * shows its answer instead of asking twice.
 */
export function useCabinWeather(position: google.maps.LatLng | null): void {
  const lat = position?.lat();
  const lng = position?.lng();
  const liveOn = useLiveConditions((s) => s.enabled);
  const live = useLiveConditions((s) => s.conditions);
  const own = useStore(ownConditions, (c) => c);
  const here = useRef({ lat, lng });
  here.current = { lat, lng };

  useEffect(() => {
    if (liveOn) return;
    const maybeFetch = (): void => {
      const at = here.current;
      if (at.lat === undefined || at.lng === undefined || inFlight) return;
      const now = Date.now();
      if (!shouldFetchConditions(lastFetch, { lat: at.lat, lng: at.lng }, now, DASH_CONDITIONS_POLICY)) return;
      const fetched = { lat: at.lat, lng: at.lng, at: now };
      lastFetch = fetched;
      inFlight = true;
      fetchLiveConditions(at.lat, at.lng, { now })
        .then((conditions) => ownConditions.set(conditions))
        .catch((err: unknown) => {
          // The last-known reading stays up.
          console.warn('[cabinWeather] Lookup failed', err);
          fetched.at = now - CONDITIONS_REFRESH_MS + RETRY_AFTER_MS;
        })
        .finally(() => {
          inFlight = false;
        });
    };
    maybeFetch();
    const timer = setInterval(maybeFetch, POLICY_TICK_MS);
    return () => clearInterval(timer);
  }, [liveOn, lat, lng]);

  const conditions = liveOn ? live : own;
  const isHere = conditions !== null && lat !== undefined && lng !== undefined
    && haversineMeters(conditions.lat, conditions.lng, lat, lng) <= SHOW_WITHIN_M;
  const shown = isHere ? formatDashConditions(conditions) : '';
  useEffect(() => {
    setCarWeatherText(shown);
  }, [shown]);
}
