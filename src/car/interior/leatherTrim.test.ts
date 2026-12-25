// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { VEHICLES, type VehicleType } from '../VehicleManager';
import { GPU_PROFILES, type FrustumCuller } from './performance';
import { CarInteriorDetailProps } from './CarInteriorDetailProps';
import { CarInteriorDoorBuilder } from './CarInteriorDoorBuilder';
import { CarInteriorSeatBuilder } from './CarInteriorSeatBuilder';
import type { CarInteriorMaterials } from './CarInteriorMaterials';
import { GeometryFactory } from './GeometryFactory';
import { LEATHER_STITCHING, LEATHER_TILE_M, leatherBox, stitchLeather } from './leatherTrim';
import { LODManager } from './LODManager';
import { createMaterials } from './MaterialFactory';

/**
 * The leather used to read as corduroy with black speckle: each box face
 * squeezed the same three tiles onto itself, and the normal map averaged a 35°
 * tilt. These hold the grain to one scale and one gentle slope.
 */
describe('leather trim', () => {
  const painted = new WeakMap<object, { data: Uint8ClampedArray; width: number }>();

  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext' as never).mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      return {
        createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w }),
        putImageData: (img: { data: Uint8ClampedArray; width: number }) => painted.set(this, img),
        fillRect: () => undefined,
        fillStyle: '',
      };
    } as never);
  });
  afterEach(() => vi.restoreAllMocks());

  const vehicles = Object.keys(VEHICLES) as VehicleType[];
  const materialsFor = (type: VehicleType) =>
    createMaterials(VEHICLES[type], GPU_PROFILES.medium) as unknown as CarInteriorMaterials;

  /** Seats, doors and detail props: everything the builders cover in leather. */
  function buildLeather(type: VehicleType) {
    const materials = materialsFor(type);
    const group = new THREE.Group();
    const lod = new LODManager({ update: () => undefined } as unknown as FrustumCuller);
    new CarInteriorSeatBuilder(group, materials, VEHICLES[type], 'medium').build();
    new CarInteriorDoorBuilder(group, materials, 'medium', new GeometryFactory(), lod).build();
    CarInteriorDetailProps.build(group, materials, 'medium');
    const parts: THREE.Mesh[] = [];
    group.traverse((o) => {
      if (o instanceof THREE.Mesh && o.material === materials.leather) parts.push(o);
    });
    return { group, parts };
  }

  it('lays the grain at one physical scale on every leather part, in both directions', () => {
    const { parts } = buildLeather('sedan');
    // 6 seat boxes, 2 armrests, the visor and the shifter boot.
    expect(parts).toHaveLength(10);
    for (const { geometry } of parts.filter((p) => p.geometry instanceof THREE.BoxGeometry)) {
      const pos = geometry.getAttribute('position');
      const uv = geometry.getAttribute('uv');
      for (let v = 0; v < pos.count; v += 4) {
        const at = (i: number) => new THREE.Vector3().fromBufferAttribute(pos, v + i);
        const uvAt = (i: number) => new THREE.Vector2().fromBufferAttribute(uv as THREE.BufferAttribute, v + i);
        // Vertices 0→1 run along u, 0→2 along v.
        for (const i of [1, 2]) {
          const metres = at(i).distanceTo(at(0));
          expect(metres / uvAt(i).distanceTo(uvAt(0))).toBeCloseTo(LEATHER_TILE_M, 5);
        }
      }
    }
  });

  it.each(vehicles)('%s: the grain is a gentle emboss, not rubble', (type) => {
    const { map, normalMap, normalScale } = materialsFor(type).leather;
    // The UVs are already in tiles; a repeat on top would shrink the grain again.
    expect(map!.repeat.toArray()).toEqual([1, 1]);
    expect(normalMap!.repeat.toArray()).toEqual([1, 1]);
    const { data } = painted.get(normalMap!.image as object)!;
    let sum = 0;
    let max = 0;
    for (let i = 0; i < data.length; i += 4) {
      const [x, y, z] = [data[i]! / 127.5 - 1, data[i + 1]! / 127.5 - 1, data[i + 2]! / 127.5 - 1];
      const tilt = (Math.atan2(Math.hypot(x, y) * normalScale.x, z) * 180) / Math.PI;
      sum += tilt;
      max = Math.max(max, tilt);
    }
    const mean = sum / (data.length / 4);
    expect(mean).toBeGreaterThan(1.5);
    expect(mean).toBeLessThan(10);
    expect(max).toBeLessThan(25);
  });

  it('tiles: the wrap is no rougher than the middle of the hide', () => {
    const { data, width } = painted.get(materialsFor('sedan').leather.map!.image as object)!;
    const step = (x0: number, x1: number) => {
      let sum = 0;
      for (let y = 0; y < width; y++) sum += Math.abs(data[(y * width + x0) * 4]! - data[(y * width + x1) * 4]!);
      return sum / width;
    };
    let inside = 0;
    for (let x = 0; x < width - 1; x++) inside += step(x, x + 1) / (width - 1);
    expect(step(width - 1, 0)).toBeLessThan(inside * 1.5);
  });

  it.each(['px', 'nx', 'py', 'ny', 'pz', 'nz'] as const)('sews the %s seam on that face, inside its edges, facing out', (face) => {
    const size = new THREE.Vector3(0.3, 0.2, 0.4);
    const part = new THREE.Mesh(leatherBox(size.x, size.y, size.z, [face]), new THREE.MeshStandardMaterial());
    stitchLeather(part, VEHICLES.sedan);
    const thread = part.children[0] as THREE.Mesh;
    expect(thread.name).toBe(LEATHER_STITCHING);

    const axis = face[1] as 'x' | 'y' | 'z';
    const sign = face[0] === 'p' ? 1 : -1;
    const pos = thread.geometry.getAttribute('position');
    const index = thread.geometry.getIndex()!;
    const v = (i: number) => new THREE.Vector3().fromBufferAttribute(pos, i);
    expect(index.count).toBeGreaterThan(0);
    for (let i = 0; i < pos.count; i++) {
      const p = v(i);
      const lift = p[axis] * sign - size[axis] / 2;
      expect(lift).toBeGreaterThan(0);
      expect(lift).toBeLessThan(0.002);
      for (const other of (['x', 'y', 'z'] as const).filter((a) => a !== axis)) {
        expect(Math.abs(p[other])).toBeLessThan(size[other] / 2 - 0.01);
      }
    }
    for (let i = 0; i < index.count; i += 3) {
      const [a, b, c] = [v(index.getX(i)), v(index.getX(i + 1)), v(index.getX(i + 2))];
      expect(b.sub(a).cross(c.sub(a)).normalize()[axis] * sign).toBeCloseTo(1, 5);
    }
  });

  it.each(vehicles)('%s: every seam is lit thread on its own part, never a light', (type) => {
    const { group, parts } = buildLeather(type);
    stitchLeather(group, VEHICLES[type]);
    const threads: THREE.Mesh[] = [];
    group.traverse((o) => {
      if (o.name === LEATHER_STITCHING) threads.push(o as THREE.Mesh);
    });
    // Everything but the shifter boot.
    expect(threads).toHaveLength(9);
    expect(new Set(threads.map((t) => t.material)).size).toBe(1);
    for (const t of threads) expect(parts).toContain(t.parent);
    const mat = threads[0]!.material as THREE.MeshStandardMaterial;
    expect(mat.emissive.getHex()).toBe(0);
    // Cortianics' spec asks for gold contrast stitching.
    expect(mat.color.r / mat.color.b > 5).toBe(type === 'cortianics');
  });
});
