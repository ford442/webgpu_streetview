// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ set: vi.fn(), pending: [] as Array<(m: number | null) => void> }));
vi.mock('../../car', () => ({ setCarElevation: h.set }));
vi.mock('../../services/geo/elevation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/geo/elevation')>()),
  lookupElevation: () => new Promise((resolve) => { h.pending.push(resolve); }),
}));

import { useCabinElevation } from './useCabinElevation';

const at = (lat: number, lng: number) => ({ lat: () => lat, lng: () => lng }) as google.maps.LatLng;
const answer = (index: number, metres: number | null) => act(async () => { h.pending[index]!(metres); });

beforeEach(() => {
  h.set.mockClear();
  h.pending.length = 0;
});

describe('useCabinElevation', () => {
  it('shows the elevation, and looks it up again only for a new cell', async () => {
    const view = renderHook(({ p }) => useCabinElevation(p), { initialProps: { p: at(37.8691, -122.2549) } });
    await answer(0, 52);
    expect(h.set.mock.calls).toEqual([['—'], ['52 m']]);
    view.rerender({ p: at(37.86915, -122.25492) });
    expect(h.pending).toHaveLength(1);
    view.rerender({ p: at(37.8712, -122.2549) });
    expect(h.pending).toHaveLength(2);
    expect(h.set).toHaveBeenCalledTimes(2); // the old reading stays up between neighbouring cells
    await answer(1, 61);
    expect(h.set).toHaveBeenLastCalledWith('61 m');
  });

  it('blanks the readout on a jump, and drops an answer for the place it left', async () => {
    const view = renderHook(({ p }) => useCabinElevation(p), { initialProps: { p: at(37.8691, -122.2549) } });
    await answer(0, 52);
    view.rerender({ p: at(39.7392, -104.9903) }); // Denver
    expect(h.set).toHaveBeenLastCalledWith('—');
    view.rerender({ p: at(40.758, -73.9855) }); // New York, before Denver answers
    await answer(1, 1608);
    expect(h.set).toHaveBeenLastCalledWith('—');
    await answer(2, 16);
    expect(h.set).toHaveBeenLastCalledWith('16 m');
  });

  it('shows the placeholder when the lookup fails', async () => {
    renderHook(() => useCabinElevation(at(1, 2)));
    await answer(0, null);
    expect(h.set).toHaveBeenLastCalledWith('—');
  });
});
