import { describe, expect, it, vi } from 'vitest';
import { CarInterior } from './CarInterior';
import { CarInteriorLightingManager } from './interior/CarInteriorLightingManager';

/** The real methods and lighting rig over a recorded pano environment; no scene, no renderer. */
function makeInterior() {
  const panoEnvironment = { setIntensity: vi.fn(), setSkyGrade: vi.fn(), setFromEquirect: vi.fn() };
  const lightingManager = new CarInteriorLightingManager(
    undefined, undefined, null, null, null, null, null,
    undefined, undefined, undefined, undefined, undefined, undefined, null, null,
  );
  const interior = Object.assign(Object.create(CarInterior.prototype) as CarInterior, {
    panoEnvironment,
    lightingManager,
  });
  const last = () => ({
    level: panoEnvironment.setIntensity.mock.lastCall![0] as number,
    grade: panoEnvironment.setSkyGrade.mock.lastCall![0] as { keep: number; add: number[] },
  });
  return { interior, panoEnvironment, last };
}

describe('CarInterior pano light', () => {
  it('sun, night and rain all reach the IBL level and colour', () => {
    const { interior, last } = makeInterior();
    interior.setSunPosition(0, 0.785);
    expect(last()).toEqual({ level: 1, grade: { keep: 1, add: [0, 0, 0] } });

    interior.setSunPosition(0, 0.052);
    expect(last().grade.add[0]!).toBeGreaterThan(last().grade.add[2]!);
    expect(last().level).toBeLessThan(1);

    interior.setInteriorLighting(true, 1, false);
    expect(last().level).toBeCloseTo(0.18, 5);
    expect(last().grade.add[2]!).toBeGreaterThan(last().grade.add[0]!);

    interior.setSunPosition(0, 0.785);
    interior.setWeatherIntensity(1);
    interior.setInteriorLighting(true, 0, false); // the frame loop's call
    expect(last().grade.keep).toBeLessThan(0.5);
  });

  it('grades before it filters, so a hop filters the new pano once', () => {
    const { interior, panoEnvironment } = makeInterior();
    const pano = {} as HTMLCanvasElement;
    interior.setEnvironmentFromPano(pano, 90);
    expect(panoEnvironment.setFromEquirect).toHaveBeenCalledWith(pano, 90);
    expect(panoEnvironment.setSkyGrade.mock.invocationCallOrder[0]!)
      .toBeLessThan(panoEnvironment.setFromEquirect.mock.invocationCallOrder[0]!);
  });
});
