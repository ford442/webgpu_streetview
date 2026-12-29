import { setCarZoomFOV } from '../../car';
import { useCabinEnvironment } from '../../hooks/useCabinEnvironment';
import { usePanoInfoPanel } from '../../hooks/usePanoInfoPanel';
import { usePovEffect } from '../../state';
import { useCabinRouteGuidance } from './useCabinRouteGuidance';

interface CabinFeedsProps {
  panorama: google.maps.StreetViewPanorama | null;
  position: google.maps.LatLng | null;
}

/**
 * What the app tells the cabin about the world: where it is, the light, the
 * route, the zoom. Renders nothing.
 *
 * The cabin is built asynchronously, and everything sent before it exists is
 * dropped. As a component keyed on `cabinEpoch` these hooks mount when there is
 * a cabin to feed, and again for a rebuilt one, so nothing waits for a hop.
 */
export function CabinFeeds({ panorama, position }: CabinFeedsProps): null {
  usePanoInfoPanel(panorama, position);
  useCabinRouteGuidance();
  useCabinEnvironment(panorama, position);
  usePovEffect((p) => p.zoom, setCarZoomFOV);
  return null;
}
