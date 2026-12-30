import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatElevation, lookupElevation, resetElevationForTests } from './elevation';

const answer = (metres: unknown, status = 200) => new Response(JSON.stringify({ elevation: [metres] }), { status });
const fetchMock = vi.fn<(url: string) => Promise<Response>>();

beforeEach(() => {
  resetElevationForTests();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('lookupElevation', () => {
  it('asks Open-Meteo, keyless, for the rounded cell', async () => {
    fetchMock.mockResolvedValue(answer(52));
    expect(await lookupElevation(37.86926, -122.254811)).toBe(52);
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      'https://api.open-meteo.com/v1/elevation?latitude=37.869&longitude=-122.255',
    );
  });

  it('asks once per cell, also while the first request is in flight', async () => {
    fetchMock.mockImplementation(async () => answer(52));
    await Promise.all([lookupElevation(37.86926, -122.254811), lookupElevation(37.8693, -122.2549)]);
    await lookupElevation(37.8691, -122.2551);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await lookupElevation(37.8712, -122.2551); // the next cell
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['an HTTP error', () => Promise.resolve(answer(1, 429))],
    ['a network error', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['a body with no number', () => Promise.resolve(answer(null))],
  ])('%s is null, then quiet for a minute, then asked again', async (_label, respond) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    fetchMock.mockImplementationOnce(respond).mockImplementation(async () => answer(9));
    expect(await lookupElevation(1, 2)).toBeNull();
    expect(await lookupElevation(3, 4)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 60_000);
    expect(await lookupElevation(1, 2)).toBe(9);
  });
});

it('formats metres, below sea level too, and a placeholder', () => {
  expect([1608.4, 0, -0.4, -413, null].map(formatElevation)).toEqual(['1608 m', '0 m', '0 m', '-413 m', '—']);
});
