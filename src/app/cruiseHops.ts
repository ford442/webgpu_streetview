/**
 * How many panorama hops one cruise tick may take.
 *
 * In car mode the gearshift decides (P/N 0, D 1, 2/3 more). Free look parks
 * plain cruise, so looking around never moves you; but a routed drive was
 * started from the trip planner, so it carries on at one hop per tick there.
 */
export function cruiseHopsPerTick(
  viewMode: 'freelook' | 'car',
  gearHops: () => number,
  routeActive: boolean,
): number {
  if (viewMode === 'car') return gearHops();
  return routeActive ? 1 : 0;
}
