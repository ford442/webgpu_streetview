// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { VEHICLE_LIST, VEHICLES, type VehicleConfig } from '../VehicleManager';
import { CarInteriorDetailProps } from './CarInteriorDetailProps';
import { CarInteriorGlazingBuilder } from './CarInteriorGlazingBuilder';
import type { CarInteriorMaterials } from './CarInteriorMaterials';
import { isShown } from './InteractionHelper';
import { CarInteriorShellBuilder } from './CarInteriorShellBuilder';
import { CarInteriorLightingManager } from './CarInteriorLightingManager';
import { domeLensProfile, headlinerBounceProfile } from './CabinDomeLamp';
import { cabinEmitterTargets, headlinerBounceLevel } from './cabinLightingRamps';

type Quality = 'high' | 'medium' | 'low';

function buildShell(config: VehicleConfig, quality: Quality = 'medium') {
  const interiorGroup = new THREE.Group();
  const roofGroup = new THREE.Group();
  const shell = new CarInteriorShellBuilder(interiorGroup, roofGroup, config, quality, true);
  shell.buildCabin();
  const dome = shell.buildDomeLight();
  roofGroup.updateMatrixWorld(true);
  interiorGroup.updateMatrixWorld(true);
  return { interiorGroup, roofGroup, dome };
}

/** What an eye at seat height sees looking straight up at (x, z), nearest first. */
function lookUp(roofGroup: THREE.Group, x: number, z: number): THREE.Object3D[] {
  const ray = new THREE.Raycaster(new THREE.Vector3(x, 1.2, z), new THREE.Vector3(0, 1, 0));
  ray.layers.enableAll();
  return ray.intersectObjects(roofGroup.children, true).map((hit) => hit.object);
}

const roofed = VEHICLE_LIST.filter((v) => v.hasRoof);

describe('dome lamp', () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext' as never).mockReturnValue(null as never);
  });
  afterEach(() => vi.restoreAllMocks());

  it.each(roofed.map((v) => [v.type, v] as const))('%s: the halo is behind the lens and in front of the headliner', (_type, config) => {
    const { roofGroup, dome } = buildShell(config);
    const halo = dome.glowSprites[0]!.mesh;
    const roof = roofGroup.children.find((o) => (o as THREE.Mesh).material === dome.headlinerMat)!;

    const overLamp = lookUp(roofGroup, 0.01, 0.3);
    expect(overLamp[0]).toBe(dome.domeLightFixtureMesh);
    expect(overLamp.indexOf(halo)).toBeGreaterThan(0);

    // Just outside the bezel the halo is what lights the headliner.
    const beside = lookUp(roofGroup, 0.2, 0.3);
    expect(beside[0]).toBe(halo);
    expect(beside).toContain(roof);
  });

  it.each(roofed.map((v) => [v.type, v] as const))('%s: the switch sits on the headliner and rides the roof', (_type, config) => {
    const { roofGroup, dome } = buildShell(config);
    expect(dome.domeSwitchMesh.parent).toBe(roofGroup);
    const hits = new THREE.Raycaster(new THREE.Vector3(-0.15, 1.2, -0.1), new THREE.Vector3(0, 1, 0))
      .intersectObjects(roofGroup.children, true);
    expect(hits[0]!.object).toBe(dome.domeSwitchMesh);
    const behind = hits.find((h) => h.object !== dome.domeSwitchMesh)!;
    expect(behind.distance - hits[0]!.distance).toBeLessThan(0.01);
  });

  describe('without a roof (convertible)', () => {
    const config = VEHICLES.convertible;
    const lenses = (group: THREE.Group) => {
      const found: THREE.Mesh[] = [];
      group.traverse((o) => { if (o.name === 'domeLens') found.push(o as THREE.Mesh); });
      return found;
    };

    it.each(['high', 'medium', 'low'] as const)('%s: the lamp and switch ride the windshield header, not the roof', (quality) => {
      const { interiorGroup, roofGroup, dome } = buildShell(config, quality);
      expect(roofGroup.children).toHaveLength(0);
      expect(dome.headlinerMat).toBeNull();
      expect(dome.glowSprites).toHaveLength(0);
      expect(interiorGroup.getObjectByName('domeSwitch')).toBe(dome.domeSwitchMesh);

      const pair = lenses(interiorGroup);
      expect(pair).toHaveLength(2);
      expect(pair).toContain(dome.domeLightFixtureMesh);
      // One material, so the lighting manager lights both through one handle.
      expect(pair[0]!.material).toBe(pair[1]!.material);
      expect((pair[0]!.material as THREE.MeshStandardMaterial).emissiveIntensity).toBe(0);

      // The housing bites into the header bar (y 1.57-1.63, z -0.93…-0.87).
      const header = new THREE.Box3(new THREE.Vector3(-1, 1.57, -0.93), new THREE.Vector3(1, 1.63, -0.87));
      const housing = new THREE.Box3().setFromObject(interiorGroup.getObjectByName('headerLampHousing')!);
      expect(housing.intersectsBox(header)).toBe(true);
    });

    it('the driver sees a lit lens and the switch past the visor, mirror stem and header', () => {
      const { interiorGroup, dome } = buildShell(config);
      const mat = () => new THREE.MeshStandardMaterial({ side: THREE.DoubleSide });
      const mats: CarInteriorMaterials = {
        dashboard: mat(), leather: mat(), frame: mat(), metal: mat(),
        glass: mat(), mirror: mat(), accent: mat(), chrome: new THREE.MeshPhysicalMaterial(),
      };
      new CarInteriorGlazingBuilder(interiorGroup, mats, 'medium').build();
      CarInteriorDetailProps.build(interiorGroup, mats, 'medium');
      interiorGroup.updateMatrixWorld(true);

      const { x, y, z } = config.cameraPosition;
      const eye = new THREE.Vector3(x, y, z + config.defaultSeatOffset);
      const ray = new THREE.Raycaster();
      ray.layers.enableAll();
      const firstHit = (target: THREE.Object3D) => {
        const at = new THREE.Box3().setFromObject(target).getCenter(new THREE.Vector3());
        ray.set(eye, at.sub(eye).normalize());
        return ray.intersectObject(interiorGroup, true)[0]?.object;
      };
      expect(firstHit(dome.domeLightFixtureMesh)).toBe(dome.domeLightFixtureMesh);
      expect(firstHit(dome.domeSwitchMesh)).toBe(dome.domeSwitchMesh);
    });
  });

  it('a switch on a hidden roof is not shown, so it cannot be clicked', () => {
    const { roofGroup, dome } = buildShell(VEHICLES.sedan);
    expect(isShown(dome.domeSwitchMesh)).toBe(true);
    roofGroup.visible = false;
    expect(isShown(dome.domeSwitchMesh)).toBe(false);
  });

  it('Low has no halo quad but still lights the headliner', () => {
    const { dome } = buildShell(VEHICLES.sedan, 'low');
    expect(dome.glowSprites).toHaveLength(0);
    expect(dome.headlinerMat).not.toBeNull();
  });

  it('the lighting manager raises the headliner with the dome and puts it out again', () => {
    const { dome } = buildShell(VEHICLES.sedan);
    const manager = new CarInteriorLightingManager(
      undefined, undefined, null, null, null, null, null,
      undefined, undefined, undefined, undefined, undefined, undefined, null, null,
    );
    manager.setReducedMotion(true);
    manager.setHeadlinerMat(dome.headlinerMat);
    const settle = (on: boolean) => {
      for (let i = 0; i < 300; i++) manager.setInteriorLighting(true, 1, on);
      return dome.headlinerMat!.emissiveIntensity;
    };
    expect(settle(false)).toBe(0);
    expect(settle(true)).toBeCloseTo(
      headlinerBounceLevel({ effectiveNight: 1, rain: 0, headlightsOn: true, domeLightOn: true }), 5,
    );
    expect(settle(false)).toBeLessThan(1e-6);
  });
});

describe('dome lamp ramps', () => {
  const at = (effectiveNight: number, domeLightOn = true) => ({ effectiveNight, rain: 0, headlightsOn: true, domeLightOn });

  it('the headliner bounce is off with the lamp, night-weighted, and far under the lens and cluster', () => {
    expect(headlinerBounceLevel(at(1, false))).toBe(0);
    expect(headlinerBounceLevel(at(0))).toBeLessThan(headlinerBounceLevel(at(1)) * 0.2);
    const emit = cabinEmitterTargets(at(1));
    expect(headlinerBounceLevel(at(1))).toBeLessThan(emit.domeFixture * 0.1);
    expect(headlinerBounceLevel(at(1))).toBeLessThan(emit.cluster);
  });

  it('light falls off smoothly: across the lens, and over the headliner to the windshield header', () => {
    expect(domeLensProfile(0)).toBe(1);
    expect(domeLensProfile(1)).toBeCloseTo(0.5, 6);
    expect(headlinerBounceProfile(0)).toBe(1);
    for (let d = 0.1; d <= 1.6; d += 0.1) {
      expect(headlinerBounceProfile(d)).toBeLessThan(headlinerBounceProfile(d - 0.1));
    }
    // The header is ~1.2 m ahead of the lamp: dim, but not black.
    expect(headlinerBounceProfile(1.2)).toBeGreaterThan(0.1);
    expect(headlinerBounceProfile(1.2)).toBeLessThan(0.4);
  });
});
