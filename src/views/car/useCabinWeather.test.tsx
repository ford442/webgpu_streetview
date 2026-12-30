// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveConditions } from '../../types/conditions';

const h = vi.hoisted(() => ({ set: vi.fn() }));
vi.mock('../../car', () => ({ setCarWeatherText: h.set }));

const at = (lat: number, lng: number) => ({ lat: () => lat, lng: () => lng }) as google.maps.LatLng;
const BERKELEY = at(37.8693, -122.2548);
const NEW_YORK = at(40.758, -73.9855);

const reply = (code: number, temperature: number) => new Response(
  JSON.stringify({ current: { weather_code: code, temperature_2m: temperature } }),
);
const fetchMock = vi.fn<(url: string) => Promise<Response>>();
const settle = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const shown = () => h.set.mock.lastCall![0] as string;

/** Fresh modules: the hook keeps its reading for the session. */
async function load() {
  vi.resetModules();
  const { useCabinWeather } = await import('./useCabinWeather');
  const { liveConditionsStore } = await import('../../state');
  return { useCabinWeather, liveConditionsStore };
}

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  h.set.mockClear();
  fetchMock.mockReset().mockImplementation(async () => reply(63, 12));
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('useCabinWeather', () => {
  it('shows the weather here with live conditions off, and leaves them off', async () => {
    const { useCabinWeather, liveConditionsStore } = await load();
    renderHook(() => useCabinWeather(BERKELEY));
    await settle();
    expect(shown()).toBe('12°C · Rain');
    expect(liveConditionsStore.get()).toMatchObject({ enabled: false, conditions: null });
  });

  it('hides the old place at once on a jump, then shows the new one', async () => {
    const { useCabinWeather } = await load();
    const view = renderHook(({ p }) => useCabinWeather(p), { initialProps: { p: BERKELEY } });
    await settle();
    fetchMock.mockImplementation(async () => reply(75, -3));
    view.rerender({ p: NEW_YORK });
    expect(shown()).toBe('');
    await settle(15_000);
    expect(shown()).toBe('-3°C · Snow');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('a hop, a wait or re-entering car mode does not buy a request', async () => {
    const { useCabinWeather } = await load();
    const view = renderHook(({ p }) => useCabinWeather(p), { initialProps: { p: BERKELEY } });
    await settle();
    view.rerender({ p: at(37.8702, -122.2548) });
    await settle(9 * 60_000);
    view.unmount();
    renderHook(() => useCabinWeather(BERKELEY));
    expect(shown()).toBe('12°C · Rain');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await settle(60_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('keeps the last-known reading through a failure and retries a minute later', async () => {
    const { useCabinWeather } = await load();
    renderHook(() => useCabinWeather(BERKELEY));
    await settle();
    fetchMock.mockImplementation(async () => new Response('', { status: 503 }));
    await settle(10 * 60_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(shown()).toBe('12°C · Rain');
    fetchMock.mockImplementation(async () => reply(0, 20));
    await settle(75_000);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(shown()).toBe('20°C · Clear');
  });

  it('with live conditions on it shows their answer and asks nothing itself', async () => {
    const { useCabinWeather, liveConditionsStore } = await load();
    liveConditionsStore.setEnabled(true);
    renderHook(() => useCabinWeather(BERKELEY));
    await settle(60_000);
    expect(fetchMock).not.toHaveBeenCalled();
    const conditions = { lat: 37.87, lng: -122.25, weatherCode: 3, temperatureC: 15 } as LiveConditions;
    act(() => liveConditionsStore.update({ conditions }));
    expect(shown()).toBe('15°C · Overcast');
  });
});
