import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CarInteriorLightingManager } from './CarInteriorLightingManager';
import { NEUTRAL_SKY_GRADE, cabinEmitterTargets, cabinFillTargets } from './cabinLightingRamps';

function makeRig(clinical = false) {
  const sun = new THREE.DirectionalLight(0xffffff, 0);
  const dome = new THREE.SpotLight(0xffe8b0, 0);
  const headlights = new THREE.SpotLight(0xffffcc, 0);
  const dash = new THREE.PointLight(0xffe6c2, 0);
  const cluster = new THREE.MeshStandardMaterial();
  const manager = new CarInteriorLightingManager(
    headlights, dome, null, null, null, cluster, null,
    undefined, undefined, undefined, undefined, undefined, undefined,
    null, null, sun, dash, clinical,
  );
  manager.setReducedMotion(true);
  const settle = (night: number, domeOn = false) => {
    for (let frame = 0; frame < 240; frame++) {
      manager.setInteriorLighting(true, night, domeOn);
    }
  };
  return { manager, sun, dome, headlights, dash, cluster, settle };
}

describe('CarInteriorLightingManager night-preset sun', () => {
  it.each([false, true])('lets cabin emitters lead at night even with the real sun up (clinical=%s)', (clinical) => {
    const rig = makeRig(clinical);
    rig.manager.setSunState(0.6, 0.6);
    rig.settle(0);
    expect(rig.sun.intensity).toBeCloseTo(1.55, 4);
    const position = rig.sun.position.clone();
    const color = rig.sun.color.clone();

    const dayIntensity = rig.sun.intensity;
    rig.manager.setInteriorLighting(true, 1, false);
    expect(rig.sun.intensity).toBeGreaterThan(0);
    expect(rig.sun.intensity).toBeLessThan(dayIntensity);
    rig.settle(1);
    expect(rig.manager.getSunNightFactor()).toBe(0);
    expect(rig.manager.getEffectiveNight()).toBe(1);
    expect(rig.sun.intensity).toBeLessThan(0.00001);
    expect(rig.sun.position).toEqual(position);
    expect(rig.sun.color).toEqual(color);

    const input = { effectiveNight: 1, rain: 0, headlightsOn: true, domeLightOn: false, clinical };
    const fill = cabinFillTargets(input);
    expect(rig.dome.intensity).toBe(0);
    expect(rig.headlights.intensity).toBeCloseTo(fill.headlights, 4);
    expect(rig.dash.intensity).toBeCloseTo(fill.dash, 4);
    expect(rig.cluster.emissiveIntensity).toBeCloseTo(cabinEmitterTargets(input).cluster, 4);

    rig.settle(1, true);
    expect(rig.dome.intensity).toBeCloseTo(cabinFillTargets({ ...input, domeLightOn: true }).dome, 4);
    expect(rig.sun.intensity).toBeLessThan(0.00001);

    rig.settle(0);
    expect(rig.sun.intensity).toBeCloseTo(1.55, 4);
  });

  it('preserves overcast attenuation through preset changes and sun refreshes', () => {
    const rig = makeRig();
    rig.manager.setWeatherIntensity(1);
    rig.manager.setSunState(0.6, 0.6);
    rig.settle(0);
    expect(rig.sun.intensity).toBeCloseTo(1.55 * 0.25, 4);
    rig.settle(0.5);
    expect(rig.sun.intensity).toBeCloseTo(1.55 * 0.25 * 0.5, 4);
    rig.settle(1);

    rig.manager.setSunState(-0.4, 0.8);
    rig.settle(1);
    expect(rig.sun.intensity).toBeLessThan(0.00001);
    rig.settle(0);
    expect(rig.sun.intensity).toBeCloseTo(1.55 * 0.25, 4);
  });

  it('does not invent direct sunlight when the real sun is below the horizon', () => {
    const rig = makeRig();
    rig.manager.setSunState(0.6, -0.4);
    rig.settle(0);
    expect(rig.manager.getEffectiveNight()).toBe(1);
    expect(rig.sun.intensity).toBe(0);
    rig.settle(1);
    expect(rig.sun.intensity).toBe(0);
  });
});

describe('CarInteriorLightingManager overcast colour', () => {
  it('rain greys the sun and sky tints, and clearing restores them exactly', () => {
    const sun = new THREE.DirectionalLight(0xffffff, 0);
    const hemi = new THREE.HemisphereLight(0xffffff, 0x1a1a28, 0);
    const manager = new CarInteriorLightingManager(
      undefined, undefined, null, null, null, null, null,
      hemi, undefined, undefined, undefined, undefined, undefined,
      null, null, sun,
    );
    // Low sun: golden hour.
    manager.setSunState(0.4, 0.05);
    const clearSun = sun.color.clone();
    const clearSky = hemi.color.clone();
    const sat = (c: THREE.Color) => Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b);

    manager.setWeatherIntensity(1);
    expect(sat(sun.color)).toBeLessThan(sat(clearSun) * 0.5);
    expect(sat(hemi.color)).toBeLessThan(sat(clearSky) * 0.5);

    // Sun updates while it rains stay grey.
    manager.setSunState(0.41, 0.05);
    expect(sat(sun.color)).toBeLessThan(sat(clearSun) * 0.5);

    manager.setWeatherIntensity(0);
    manager.setSunState(0.4, 0.05);
    expect(sun.color.equals(clearSun)).toBe(true);
    expect(hemi.color.equals(clearSky)).toBe(true);
  });
});

describe('CarInteriorLightingManager pano IBL', () => {
  it('follows the sun down by day and keeps the night floor', () => {
    const { manager } = makeRig();
    // No sun state yet: the pano is taken at face value.
    expect(manager.getIblIntensity(0)).toBe(1);

    manager.setSunState(0.6, 0.6);
    expect(manager.getIblIntensity(0)).toBe(1);

    manager.setSunState(0.6, 0.08);
    const golden = manager.getIblIntensity(0);
    expect(golden).toBeLessThan(0.7);
    expect(golden).toBeGreaterThan(0.5);
    expect(manager.getIblIntensity(1)).toBeCloseTo(0.18, 5);

    manager.setSunState(0.6, 0.6);
    expect(manager.getIblIntensity(0)).toBe(1);
  });
});

describe('CarInteriorLightingManager pano colour', () => {
  it('takes the pano at face value until there is a sun, then follows hour, night and rain', () => {
    const { manager } = makeRig();
    expect(manager.getSkyGrade(0)).toEqual(NEUTRAL_SKY_GRADE);

    manager.setSunState(0.6, 0.6);
    expect(manager.getSkyGrade(0)).toEqual(NEUTRAL_SKY_GRADE);

    manager.setSunState(0.6, 0.05);
    const golden = manager.getSkyGrade(0);
    expect(golden.add[0]).toBeGreaterThan(golden.add[2]);

    const night = manager.getSkyGrade(1);
    expect(night.add[2]).toBeGreaterThan(night.add[0]);

    manager.setSunState(0.6, 0.6);
    manager.setWeatherIntensity(1);
    expect(manager.getSkyGrade(0).keep).toBeLessThan(0.5);
    manager.setWeatherIntensity(0);
    expect(manager.getSkyGrade(0)).toEqual(NEUTRAL_SKY_GRADE);
  });
});
