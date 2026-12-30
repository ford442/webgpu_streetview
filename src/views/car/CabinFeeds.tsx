import { setCarZoomFOV } from '../../car';
import { useCabinEnvironment } from '../../hooks/useCabinEnvironment';
import { usePanoInfoPanel } from '../../hooks/usePanoInfoPanel';
import { usePovEffect } from '../../state';
import { useCabinElevation } from './useCabinElevation';
import { useCabinRouteGuidance } from './useCabinRouteGuidance';
import { useCabinWeather } from './useCabinWeather';

interface CabinFeedsProps {
  panorama: google.maps.StreetViewPanorama | null;
  position: google.maps.LatLng | null;
}

/**
 * What the app tells the cabin about the world: where it is and how high, the
 * weather and light, the route, the zoom. Renders nothing.
 *
 * The cabin is built asynchronously, and everything sent before it exists is
 * dropped. As a component keyed on `cabinEpoch` these hooks mount when there is
 * a cabin to feed, and again for a rebuilt one, so nothing waits for a hop.
 */
export function CabinFeeds({ panorama, position }: CabinFeedsProps): null {
  usePanoInfoPanel(panorama, position);
  useCabinElevation(position);
  useCabinWeather(position);
  useCabinRouteGuidance();
  useCabinEnvironment(panorama, position);
  usePovEffect((p) => p.zoom, setCarZoomFOV);
  return null;
}
