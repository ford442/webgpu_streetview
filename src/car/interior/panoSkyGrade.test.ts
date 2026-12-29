import { describe, expect, it } from 'vitest';
import { NEUTRAL_SKY_GRADE, skyGrade } from './cabinLightingRamps';
import { gradeSkyPixels } from './panoSkyGrade';

function grade(rgba: number[], by: Parameters<typeof gradeSkyPixels>[2]): number[] {
  const out = new Uint8ClampedArray(rgba.length);
  gradeSkyPixels(Uint8ClampedArray.from(rgba), out, by);
  return [...out];
}

describe('gradeSkyPixels', () => {
  it('neutral returns every byte value, and the alpha, as it was', () => {
    const ramp = Array.from({ length: 256 }, (_, v) => [v, 255 - v, (v * 7) % 256, v]).flat();
    expect(grade(ramp, NEUTRAL_SKY_GRADE)).toEqual(ramp);
  });

  it('turns a pale horizon gold at golden hour and leaves black black', () => {
    const by = skyGrade({ sunAltitude: 0.05, effectiveNight: 0.1, rain: 0 });
    const [r, , b] = grade([195, 210, 230, 255], by);
    expect(r!).toBeGreaterThan(b!);
    expect(grade([0, 0, 0, 255], by)).toEqual([0, 0, 0, 255]);
  });

  it('works in linear light: a full grey-out lands on the texel luminance', () => {
    // sRGB 188 is linear ~0.5; pure green of it has luminance 0.7152 * 0.5.
    const [r, g, b] = grade([0, 188, 0, 255], { keep: 0, add: [1, 1, 1] });
    expect(r).toBe(g);
    expect(g).toBe(b);
    expect(Math.abs(g! - 161)).toBeLessThanOrEqual(1);
  });

  it('clips instead of wrapping when a tone pushes a white cloud past 1', () => {
    expect(grade([255, 255, 255, 255], { keep: 0.4, add: [0.95, 0.5, 0.2] })[0]).toBe(255);
  });
});
