// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** The cabin runtime as the bridge sees it: calls made before `initCarMode` reach nothing. */
const cabin = vi.hoisted(() => {
  const state = { built: 0, got: {} as Record<string, unknown[]>, release: [] as (() => void)[] };
  const feed = (name: string) => (...args: unknown[]) => { if (state.built) state.got[name] = args; };
  return { state, feed };
});

vi.mock('../../car', () => ({
  ...Object.fromEntries([
    'setCarSteering', 'setCarWipers', 'setCarSeatOffset', 'updateCarGauges', 'setWindowTint',
    'setMirrorStreetViewCanvas', 'setCarWeatherAmbient', 'setCarInteriorEditMode', 'triggerCarInteriorPress',
    'setCarWeather', 'updateCarMode', 'applyVehicleTelemetry', 'toggleCarMode',
  ].map((name) => [name, cabin.feed(name)])),
  initCarMode: () => {
    cabin.state.built++;
    return { interior: { setInteriorLighting: cabin.feed('setInteriorLighting') } };
  },
  disposeCarMode: () => { cabin.state.built = 0; },
  isCarCenterDisplayHit: () => false,
  cycleCarDisplayPage: () => {},
  isConvertibleOpen: () => false,
  getCurrentVehicleType: () => 'sedan',
  gearHopCount: () => 0,
  CabinAudio: class { start = async () => {}; update = () => {}; dispose = () => {}; },
  createCabinRendererAsync: () => new Promise((resolve) => { cabin.state.release.push(() => resolve(undefined)); }),
  preloadWebGPUCabinRenderer: async () => {},
  resolveCabinRendererPreference: () => 'webgpu',
  detectGPUProfile: () => ({}),
  createCabinPovSync: () => ({ sync: () => {} }),
}));
vi.mock('../../car/eager', () => ({
  VehicleSim: class {
    setVehicle() {} noteGear() {} noteHeading() {} notePanoHop() {} reset() {} dispose() {}
    update = () => ({ speedKmh: 0 });
  },
  useVehicleTelemetry: () => ({}),
  vehicleTelemetryStore: { set: () => {} },
}));
vi.mock('../../renderer', () => ({
  publishCameraSpeed: () => {},
  frameTailScheduler: { producerDone: () => {} },
}));

import { useCarDashboardBridge, type UseCarDashboardBridgeOptions } from './useCarDashboardBridge';

const containerRef = { current: document.createElement('div') };
const base: UseCarDashboardBridgeOptions = {
  containerRef,
  registerCarModeState: () => {},
  controlMode: 'STEER',
  position: null,
  canvas: document.createElement('canvas'),
  wipersEnabled: false,
  headlightsOn: true,
  domeLightOn: false,
  nightIntensity: 1,
  rainIntensity: 40,
  wind: 0,
  fogDensity: 0,
  snowIntensity: 0,
  sunAltitude: -1,
  isRoofOpen: false,
  windowTint: 0.1,
  seatDistance: 0.35,
  onNavigate: () => {},
  gearRef: { current: 'P' },
} as unknown as UseCarDashboardBridgeOptions;

const frames = () => act(async () => { await new Promise((r) => setTimeout(r, 60)); });
const finishBuild = async () => {
  await act(async () => { await Promise.resolve(); });
  // React commits the new epoch as this act ends; the frames after it are the cabin's first.
  await act(async () => { cabin.state.release.splice(0).forEach((go) => go()); });
  await frames();
};

beforeEach(() => Object.assign(cabin.state, { built: 0, got: {}, release: [] }));

describe('useCarDashboardBridge and a cabin that arrives late', () => {
  it('sends the current settings and starts drawing without waiting for one to change', async () => {
    const view = renderHook((props: UseCarDashboardBridgeOptions) => useCarDashboardBridge(props), { initialProps: base });
    await frames();
    expect(view.result.current.cabinEpoch).toBe(0);
    expect(cabin.state.got).toEqual({});

    await finishBuild();
    expect(view.result.current.cabinEpoch).toBe(1);
    expect(cabin.state.got).toMatchObject({
      setCarSeatOffset: [0.35],
      setWindowTint: [0.1],
      setCarWeather: [0.4],
      setCarInteriorEditMode: [false],
      setInteriorLighting: [true, 1, false],
    });
    expect(cabin.state.got.updateCarMode).toBeDefined(); // the frame loop runs
  });

  it('does not hand the late cabin the live Maps canvas: a hop may be holding it', async () => {
    renderHook((props: UseCarDashboardBridgeOptions) => useCarDashboardBridge(props), { initialProps: base });
    await finishBuild();
    expect(cabin.state.got.setMirrorStreetViewCanvas).toBeUndefined();
  });

  it('feeds a rebuilt cabin again when the shared device turns up', async () => {
    const view = renderHook((props: UseCarDashboardBridgeOptions) => useCarDashboardBridge(props), { initialProps: base });
    await finishBuild();
    view.rerender({ ...base, sharedGpuDevice: {} as GPUDevice });
    cabin.state.got = {};
    await finishBuild();
    expect(view.result.current.cabinEpoch).toBe(2);
    expect(cabin.state.got.setCarSeatOffset).toEqual([0.35]);
  });
});
