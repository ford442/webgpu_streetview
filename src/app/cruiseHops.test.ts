import { describe, expect, it } from 'vitest';
import { cruiseHopsPerTick } from './cruiseHops';

describe('cruiseHopsPerTick', () => {
  it('parks plain cruise in free look', () => {
    expect(cruiseHopsPerTick('freelook', () => 3, false)).toBe(0);
  });

  it('keeps a routed drive moving in free look, whatever the parked car is in', () => {
    expect(cruiseHopsPerTick('freelook', () => 0, true)).toBe(1);
  });

  it('follows the gear in car mode, with or without a route', () => {
    for (const gear of [0, 1, 3]) {
      expect(cruiseHopsPerTick('car', () => gear, false)).toBe(gear);
      expect(cruiseHopsPerTick('car', () => gear, true)).toBe(gear);
    }
  });
});
