import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { CarInteriorAnimator } from '../interior/CarInteriorAnimator';
import { needleAngle, SPEED_DIAL_MAX_KMH, type GaugeRig } from '../interior/CarInteriorGauges';
import { gaugeDialGlow, gaugeNeedleGlow } from '../interior/cabinLightingRamps';

vi.mock('../../audio/WindAudio', () => ({
  getWindAudio: () => ({
    isPlaying: () => false,
    init: async () => false,
    start: async () => {},
    stop: () => {},
    update: () => {},
  }),
}));

/** What the gauge builder hands over at Low: no fuel / temp minis. */
function lowRig(): GaugeRig {
  return {
    speedNeedle: new THREE.Mesh(),
    tachoNeedle: new THREE.Mesh(),
    fuelNeedle: null,
    tempNeedle: null,
    dialMaterials: [new THREE.MeshStandardMaterial({ emissiveIntensity: 0.25 })],
    needleMaterials: [new THREE.MeshStandardMaterial()],
  };
}

function setup(quality: 'medium' | 'low', reducedMotion = false) {
  const lodManager = { updateLOD: vi.fn() } as unknown as ConstructorParameters<typeof CarInteriorAnimator>[8];
  const animator = new CarInteriorAnimator(
    new THREE.PerspectiveCamera(), new THREE.Group(), new THREE.Group(),
    null, null, null, null, null, lodManager,
    undefined, undefined, undefined, undefined, undefined,
    quality, reducedMotion,
  );
  const rig = lowRig();
  animator.setGaugeRig(rig);
  return { animator, rig };
}

/** Spread of the dial backlight over ~4 s at a standstill, long enough for one breath. */
function dialSwing(quality: 'medium' | 'low'): number {
  const { animator, rig } = setup(quality);
  animator.setNightFactor(1);
  const seen: number[] = [];
  for (let i = 0; i < 80; i++) {
    animator.update(0.05, 0);
    seen.push(rig.dialMaterials[0]!.emissiveIntensity);
  }
  return Math.max(...seen) - Math.min(...seen);
}

describe('instrument cluster at Low quality', () => {
  it.each([false, true])('follows the night ramp (reduced motion: %s)', (reducedMotion) => {
    const { animator, rig } = setup('low', reducedMotion);
    const at = (effectiveNight: number, headlightsOn: boolean) => {
      animator.setNightFactor(effectiveNight);
      animator.setHeadlightsOn(headlightsOn);
      animator.update(0.016, 0);
      const input = { effectiveNight, headlightsOn, rpmFrac: 0, breathe: 0 };
      expect(rig.dialMaterials[0]!.emissiveIntensity).toBeCloseTo(gaugeDialGlow(input), 6);
      expect(rig.needleMaterials[0]!.emissiveIntensity).toBeCloseTo(gaugeNeedleGlow(input), 6);
    };
    at(0, false);
    at(1, true);
  });

  it('moves the speed needle', () => {
    const { animator, rig } = setup('low');
    // Not half scale: that angle is 0, where an untouched mesh already sits.
    animator.setGaugeValues(SPEED_DIAL_MAX_KMH / 4, 0);
    for (let i = 0; i < 120; i++) animator.update(0.016, 45);
    expect(rig.speedNeedle.rotation.z).toBeCloseTo(needleAngle(0.25), 1);
  });

  it('does not breathe, unlike Medium', () => {
    expect(dialSwing('low')).toBeCloseTo(0, 6);
    expect(dialSwing('medium')).toBeGreaterThan(0.02);
  });
});
