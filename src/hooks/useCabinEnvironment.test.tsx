// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const lighting = { sunAzimuth: 0.6, sunAltitude: 0.6, nightIntensity: 0 };
const h = vi.hoisted(() => ({ sun: vi.fn(), pano: vi.fn() }));

vi.mock('../car', async () => ({
  // The real curve: what reaches the cabin is what is under test.
  cabinSunAltitude: (await import('../car/interior/cabinLightingRamps')).cabinSunAltitude,
  setCarSunPosition: h.sun,
  setCarPanoEnvironment: h.pano,
}));
vi.mock('../services/maps/panoEquirect', () => ({ fetchPanoEquirect: vi.fn(async () => null) }));
vi.mock('./useEnvironmentSettings', () => ({ useLightingSettings: () => lighting }));

import { sunNightFactorFromAltitude } from '../car/interior/cabinLightingRamps';
import { useCabinEnvironment } from './useCabinEnvironment';

const TOKYO = { lat: () => 35.68, lng: () => 139.69 } as google.maps.LatLng;
const panorama = { getPosition: () => TOKYO, getPano: () => 'p' } as unknown as google.maps.StreetViewPanorama;
const cabinSun = () => h.sun.mock.lastCall as [number, number];

beforeEach(() => {
  h.sun.mockClear();
  Object.assign(lighting, { sunAzimuth: 0.6, sunAltitude: 0.6, nightIntensity: 0 });
});

describe('useCabinEnvironment sun', () => {
  it('lights the cabin with the sun the road has, not the clock at the pano', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-21T16:00:00Z')); // 1 am in Tokyo
    const view = renderHook(() => useCabinEnvironment(panorama, TOKYO));
    expect(cabinSun()).toEqual([0.6, 0.6]);

    Object.assign(lighting, { sunAzimuth: 0, sunAltitude: 0.052, nightIntensity: 0.1 }); // Sunrise preset
    view.rerender();
    expect(cabinSun()).toEqual([0, 0.052]);
    vi.useRealTimers();
  });

  it('is as dark as the road when the night slider pulls it back from a real night', () => {
    lighting.sunAltitude = -1.047;
    lighting.nightIntensity = 1;
    const view = renderHook(() => useCabinEnvironment(panorama, TOKYO));
    expect(sunNightFactorFromAltitude(cabinSun()[1])).toBe(1);
    lighting.nightIntensity = 0;
    view.rerender();
    expect(sunNightFactorFromAltitude(cabinSun()[1])).toBe(0);
  });
});
