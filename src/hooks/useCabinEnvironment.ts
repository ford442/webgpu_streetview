import { useEffect } from 'react';
import { cabinSunAltitude, setCarPanoEnvironment, setCarSunPosition } from '../car';
import { fetchPanoEquirect } from '../services/maps/panoEquirect';
import { useLightingSettings } from './useEnvironmentSettings';

/**
 * Lights the car cabin with the surrounding panorama and the sun the road is lit by:
 *  - On each pano hop, fetches a low-res equirect of the panorama and hands
 *    it to the car interior, which PMREM-filters it into `scene.environment`
 *    (cached per pano id; failures keep the previous environment).
 *  - Aims the cabin's sun at the app's one sun (`useLightingSettings`): the real
 *    one at the pano while Auto is on, the preset's or the look's otherwise. The
 *    cabin once ran its own clock here, so Day over a city where it was really
 *    night left a dark cabin beside a daylit road, and no golden hour reached it.
 *
 * Mount it once the cabin exists (`CabinFeeds`): a feed sent before that is lost.
 */
export function useCabinEnvironment(
  panorama: google.maps.StreetViewPanorama | null,
  position: google.maps.LatLng | null
): void {
  // Pano → IBL environment. `position` changes on every hop.
  useEffect(() => {
    if (!panorama) return;
    const panoId = panorama.getPano();
    if (!panoId) return;
    let cancelled = false;

    fetchPanoEquirect(panoId).then((result) => {
      if (!cancelled && result) {
        setCarPanoEnvironment(result.canvas, result.centerHeading);
      }
    }).catch((err: unknown) => console.warn('[CabinEnvironment] Equirect fetch failed', err));

    return () => { cancelled = true; };
  }, [panorama, position]);

  const { sunAzimuth, sunAltitude, nightIntensity } = useLightingSettings();
  useEffect(() => {
    setCarSunPosition(sunAzimuth, cabinSunAltitude(sunAltitude, nightIntensity));
  }, [sunAzimuth, sunAltitude, nightIntensity]);
}
