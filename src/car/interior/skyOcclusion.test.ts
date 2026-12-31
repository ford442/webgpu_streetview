// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { VEHICLES, type VehicleType } from '../VehicleManager';
import { resetCabinMaterialBackendForTests, setCabinMaterialBackend } from './cabinMaterialBackend';
import { skyVisibility, type CabinDepth } from './cabinLightingRamps';
import { CarInteriorDoorBuilder } from './CarInteriorDoorBuilder';
import type { CarInteriorMaterials } from './CarInteriorMaterials';
import { CarInteriorShellBuilder } from './CarInteriorShellBuilder';
import type { CabinRenderer } from './createCabinRenderer';
import { GeometryFactory } from './GeometryFactory';
import { buildInteriorLighting } from './LightingBuilder';
import { LODManager } from './LODManager';
import { FrustumCuller } from './performance';
import { shadeFromSky } from './skyOcclusion';

vi.mock('./cabinPmrem', () => ({ createCabinPmrem: () => null }));

const DEPTHS: CabinDepth[] = ['footwell', 'console', 'seat'];

function buildBody(type: VehicleType) {
  const group = new THREE.Group();
  const mat = () => new THREE.MeshStandardMaterial();
  const materials: CarInteriorMaterials = {
    dashboard: mat(), leather: mat(), frame: mat(), metal: mat(),
    glass: mat(), mirror: mat(), accent: mat(), chrome: new THREE.MeshPhysicalMaterial(),
  };
  const config = VEHICLES[type];
  new CarInteriorDoorBuilder(
    group, materials, 'medium', new GeometryFactory(), new LODManager(new FrustumCuller()), config.hasRoof,
  ).build();
  new CarInteriorShellBuilder(group, new THREE.Group(), { ...config, hasRoof: false }, 'medium', true).buildCabin();
  group.updateMatrixWorld(true);
  return { group, materials };
}

describe('sky occlusion', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    resetCabinMaterialBackendForTests();
  });

  it('leaves the material alone on the WebGPU cabin, which shades per point', () => {
    setCabinMaterialBackend('webgpu');
    expect(shadeFromSky(new THREE.MeshStandardMaterial(), 'footwell', true).aoMap).toBeNull();
  });

  it('gets darker the deeper a surface sits, and an open car lets more in', () => {
    for (const roof of [true, false]) {
      const levels = DEPTHS.map((d) => skyVisibility(d, roof));
      expect(levels).toEqual([...levels].sort((a, b) => a - b));
      expect(new Set(levels).size).toBe(DEPTHS.length);
      for (const level of levels) {
        expect(level).toBeGreaterThan(0);
        expect(level).toBeLessThan(1);
      }
    }
    for (const d of DEPTHS) expect(skyVisibility(d, false)).toBeGreaterThan(skyVisibility(d, true));
  });

  it('puts the level where three applies it: ao = (texel - 1) * intensity + 1', () => {
    const mat = shadeFromSky(new THREE.MeshStandardMaterial(), 'console', true);
    const texel = (mat.aoMap!.image as { data: Uint8Array }).data[0]! / 255;
    expect((texel - 1) * mat.aoMapIntensity + 1).toBeCloseTo(skyVisibility('console', true), 6);
  });

  it('shades the console without darkening the dash that shares its plastic', () => {
    const { group, materials } = buildBody('sedan');
    const mesh = group.getObjectByName('centreConsole') as THREE.Mesh;
    expect((mesh.material as THREE.MeshStandardMaterial).aoMap).toBeTruthy();
    expect(materials.dashboard.aoMap).toBeNull();
  });
});

describe('window fill placement', () => {
  it('keeps both fills clear of every door and body panel', () => {
    const { group } = buildBody('sedan');
    const lights = buildInteriorLighting(
      new THREE.Scene(), new THREE.Group(), {} as CabinRenderer, VEHICLES.sedan, { quality: 'medium' },
    );
    for (const light of [lights.leftWindowLight!, lights.rightWindowLight!]) {
      let nearest = Infinity;
      group.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        nearest = Math.min(nearest, new THREE.Box3().setFromObject(obj).distanceToPoint(light.position));
      });
      // At the old 4 cm the inverse square burned a white spot into the insert.
      expect(nearest).toBeGreaterThan(0.2);
    }
  });
});
