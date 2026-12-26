// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { VEHICLES, type VehicleType } from '../VehicleManager';
import { GPU_PROFILES } from './performance';
import { CarInteriorSeatBuilder } from './CarInteriorSeatBuilder';
import type { CarInteriorMaterials } from './CarInteriorMaterials';
import { createMaterials } from './MaterialFactory';

/**
 * The cabin has no ambient blanket, so a surface can only read if it has
 * albedo to light. Two regressions made the dash invisible by construction:
 * its colour was darker than real black plastic (0x1a1a1a, linear ~0.010), and
 * its grain `map` — which *multiplies* the colour — was 0–8/255 noise, scaling
 * the diffuse term by ~0.016. The dash then only ever showed Fresnel
 * reflections by day and was pure black at night, whatever the lights did.
 *
 * jsdom has no 2D canvas, so the stub records what each factory canvas was
 * painted with and the tests read it back off `texture.image`.
 */
describe('cabin albedo', () => {
  const painted = new WeakMap<object, { data: Uint8ClampedArray }>();

  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext' as never).mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      return {
        createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        putImageData: (img: { data: Uint8ClampedArray }) => painted.set(this, img),
        fillRect: () => undefined,
        fillStyle: '',
      };
    } as never);
  });
  afterEach(() => vi.restoreAllMocks());

  /**
   * Mean linear albedo the renderer gets from a painted texture: decoded the
   * way three decodes it (per texel, sRGB only when the texture says so) and
   * multiplied by the material colour.
   */
  const effectiveAlbedo = (mat: THREE.MeshStandardMaterial): THREE.Color => {
    const img = painted.get(mat.map!.image as object);
    expect(img, 'texture was painted through the stubbed 2D context').toBeDefined();
    const srgb = mat.map!.colorSpace === THREE.SRGBColorSpace;
    const texel = new THREE.Color();
    const sum = new THREE.Color(0, 0, 0);
    const { data } = img!;
    for (let i = 0; i < data.length; i += 4) {
      texel.setRGB(data[i]! / 255, data[i + 1]! / 255, data[i + 2]! / 255);
      sum.add(srgb ? texel.convertSRGBToLinear() : texel);
    }
    return sum.multiplyScalar(4 / data.length).multiply(mat.color);
  };

  /** Mean red channel of a painted factory texture, 0–1. */
  const meanRed = (tex: THREE.Texture): number => {
    const img = painted.get(tex.image as object);
    expect(img, 'texture was painted through the stubbed 2D context').toBeDefined();
    let sum = 0;
    for (let i = 0; i < img!.data.length; i += 4) sum += img!.data[i]!;
    return sum / (img!.data.length / 4) / 255;
  };

  const vehicles = Object.keys(VEHICLES) as VehicleType[];

  it.each(vehicles)('%s: grain modulates the dash colour instead of zeroing it', (type) => {
    const { dashboard } = createMaterials(VEHICLES[type], GPU_PROFILES.medium);
    // Clinical dashes are untextured plain colour.
    if (!dashboard.map) return;
    expect(meanRed(dashboard.map)).toBeGreaterThan(0.8);
  });

  it.each(vehicles)('%s: effective dash albedo stays in the black-plastic range', (type) => {
    const { dashboard, frame } = createMaterials(VEHICLES[type], GPU_PROFILES.medium);
    const grain = dashboard.map ? meanRed(dashboard.map) : 1;
    // Linear albedo (Color is linear working space). Real black dash plastic is
    // ~0.03–0.05; the floor leaves room for the near-black cortianics trim
    // while still being ~50x what the old crushed grain left.
    expect(dashboard.color.g * grain).toBeGreaterThan(0.015);
    expect(frame.color.g).toBeGreaterThan(0.012);
  });

  it('the lab dash is pale plastic, not paper', () => {
    const { dashboard } = createMaterials(VEHICLES['science-lab'], GPU_PROFILES.medium);
    const sedan = createMaterials(VEHICLES.sedan, GPU_PROFILES.medium).dashboard;
    // At ~0.5 it was as bright as the sky by day and out-shone the cluster at night.
    expect(dashboard.color.g).toBeLessThan(0.36);
    expect(dashboard.color.g).toBeGreaterThan(sedan.color.g * 4);
  });

  // The leather canvas is painted in sRGB. Untagged, three samples it as linear
  // data and the seats, visor and armrests come out ~4x too bright: pale plaid
  // by day and a cream slab under the dome lamp instead of dark leather.
  it.each(vehicles)('%s: leather is dark, but not crushed to black', (type) => {
    const { leather } = createMaterials(VEHICLES[type], GPU_PROFILES.medium);
    const albedo = effectiveAlbedo(leather);
    expect(albedo.r).toBeGreaterThan(0.025);
    expect(albedo.r).toBeLessThan(0.1);
    expect(albedo.g).toBeGreaterThan(0.025);
    expect(albedo.g).toBeLessThan(0.1);
  });

  it('keeps the sedan leather warm and the Cortianics leather neutral charcoal', () => {
    const sedan = effectiveAlbedo(createMaterials(VEHICLES.sedan, GPU_PROFILES.medium).leather);
    expect(sedan.r / sedan.b).toBeGreaterThan(2);
    const gt = effectiveAlbedo(createMaterials(VEHICLES.cortianics, GPU_PROFILES.medium).leather);
    expect(gt.r / gt.b).toBeGreaterThan(0.75);
    expect(gt.r / gt.b).toBeLessThan(1.05);
  });

  // The quilted panels and bolsters are untextured, so they are the flattest,
  // most saturated thing on the seat if they drift from the leather around them.
  it.each(vehicles)('%s: seat panels and bolsters stay in the leather family', (type) => {
    const materials = createMaterials(VEHICLES[type], GPU_PROFILES.medium);
    const group = new THREE.Group();
    new CarInteriorSeatBuilder(
      group,
      materials as unknown as CarInteriorMaterials,
      VEHICLES[type],
      'medium',
    ).build();
    const peak = (c: THREE.Color) => Math.max(c.r, c.g, c.b);
    const leather = effectiveAlbedo(materials.leather);
    const parts = group.children.filter(
      (o): o is THREE.Mesh => o.name === 'seatPanel' || o.name === 'seatBolster',
    );
    expect(parts).toHaveLength(8);
    for (const part of parts) {
      const mat = part.material as THREE.MeshStandardMaterial;
      expect(peak(mat.color)).toBeLessThan(peak(leather) * 2);
      expect(peak(mat.color)).toBeGreaterThan(peak(leather) * 0.5);
      expect(mat.metalness).toBe(0);
      // Neutral seats get neutral panels; warm seats stay warm.
      expect(mat.color.r / mat.color.b > 1.5).toBe(leather.r / leather.b > 1.5);
    }
  });

  it('decodes only the colour map: normal maps stay raw data', () => {
    const { leather, dashboard } = createMaterials(VEHICLES.sedan, GPU_PROFILES.medium);
    expect(leather.map!.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(leather.normalMap!.colorSpace).toBe(THREE.NoColorSpace);
    expect(dashboard.normalMap!.colorSpace).toBe(THREE.NoColorSpace);
  });
});
