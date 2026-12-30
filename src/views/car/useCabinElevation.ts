import { useEffect, useRef } from 'react';
import { setCarElevation } from '../../car';
import { elevationCellKey, formatElevation, lookupElevation } from '../../services/geo/elevation';
import { haversineMeters } from '../../wasm/navigation';

/** A reading from further away than this is another place's: blank it at once, not when the new one lands. */
const KEEP_WITHIN_M = 1000;

/** Keep the dash's elevation readout on the current panorama. */
export function useCabinElevation(position: google.maps.LatLng | null): void {
  const lat = position?.lat();
  const lng = position?.lng();
  const cell = lat === undefined || lng === undefined ? null : elevationCellKey(lat, lng);
  const shownFor = useRef<{ lat: number; lng: number } | null>(null);

  useEffect(() => {
    const shown = shownFor.current;
    if (!shown || lat === undefined || lng === undefined
      || (haversineMeters(shown.lat, shown.lng, lat, lng) > KEEP_WITHIN_M)) {
      shownFor.current = null;
      setCarElevation(formatElevation(null));
    }
    if (lat === undefined || lng === undefined) return;
    // The request is left to finish (its answer is cached), only a late one is not shown.
    let current = true;
    void lookupElevation(lat, lng).then((metres) => {
      if (!current) return;
      shownFor.current = metres === null ? null : { lat, lng };
      setCarElevation(formatElevation(metres));
    });
    return () => {
      current = false;
    };
    // Keyed on the cell: hops inside it have the same elevation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cell]);
}
