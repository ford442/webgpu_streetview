import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { RearviewMirror } from '../RearviewMirror';
import { createRearviewMirrorGlslMaterial, type RearviewMirrorUniforms } from '../../shaders/rearviewMirrorGlass';
import { createVanityMirrorGlslMaterial, type VanityMirrorUniforms } from '../../shaders/vanityMirror';
import type { CabinRenderer } from './createCabinRenderer';
import { VanityMirror } from './VanityMirror';
import { linearLuminance, mirrorGlassLook } from './cabinLightingRamps';

const LEVELS = Array.from({ length: 11 }, (_, i) => i / 10);
/** 0–255 sRGB luma of a linear colour, to compare with what a screenshot reads. */
const luma = (rgb: readonly [number, number, number]) =>
  255 * new THREE.Color().setRGB(...rgb).convertLinearToSRGB().toArray().reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i]!, 0);

describe('mirrorGlassLook', () => {
  it('only ever gets darker as night falls', () => {
    for (let i = 1; i < LEVELS.length; i++) {
      const a = mirrorGlassLook(LEVELS[i - 1]!);
      const b = mirrorGlassLook(LEVELS[i]!);
      expect(linearLuminance(b.glass)).toBeLessThan(linearLuminance(a.glass));
      expect(linearLuminance(b.label)).toBeLessThan(linearLuminance(a.label));
      expect(b.photoGain).toBeLessThan(a.photoGain);
    }
  });

  it('keeps the unavailable band readable against the glass, day and night', () => {
    for (const n of LEVELS) {
      const look = mirrorGlassLook(n);
      expect(linearLuminance(look.label)).toBeGreaterThan(2 * linearLuminance(look.glass));
    }
  });

  it('sits under the night cluster well (~38) and the sky through the glass (~53)', () => {
    const night = mirrorGlassLook(1);
    expect(luma(night.glass)).toBeLessThan(20);
    expect(luma(night.label)).toBeLessThan(38);
    // A clear daytime sky, the brightest thing a mirror photograph holds.
    const sky = new THREE.Color().setStyle('rgb(205,220,235)');
    expect(luma([sky.r * night.photoGain, sky.g * night.photoGain, sky.b * night.photoGain])).toBeLessThan(60);
  });

  it('clamps out-of-range night', () => {
    expect(mirrorGlassLook(-1)).toEqual(mirrorGlassLook(0));
    expect(mirrorGlassLook(3)).toEqual(mirrorGlassLook(1));
  });
});

describe('mirror glass in the cabin', () => {
  const renderer = {} as CabinRenderer;

  it('the driver sees the rearview glass, not the housing it is mounted on', () => {
    const scene = new THREE.Scene();
    const mirror = new RearviewMirror(scene, renderer);
    scene.updateMatrixWorld(true);
    const target = mirror.getMirrorMesh().getWorldPosition(new THREE.Vector3());
    const eye = new THREE.Vector3(-0.35, 1.2, 0.2);
    const ray = new THREE.Raycaster(eye, target.clone().sub(eye).normalize());
    expect(ray.intersectObjects(scene.children, true)[0]?.object.name).toBe('RearviewGlass');
  });

  it('starts at the day look and follows the night factor, side glasses included', () => {
    const mirror = new RearviewMirror(new THREE.Scene(), renderer);
    const side = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.1), new THREE.MeshStandardMaterial());
    mirror.attachSideGlasses(side, null);
    const u = (side.material as unknown as { uniforms: RearviewMirrorUniforms }).uniforms;
    for (const n of [0, 1, 0.4]) {
      if (n > 0) mirror.setNightFactor(n);
      const look = mirrorGlassLook(n);
      expect(u.glassColor.value.toArray()).toEqual(look.glass);
      expect(u.labelColor.value.toArray()).toEqual(look.label);
      expect(u.photoGain.value).toBe(look.photoGain);
    }
  });

  it('dims the vanity crop: its source is a daylight photograph', () => {
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 0.07), new THREE.MeshBasicMaterial());
    const vanity = new VanityMirror(new THREE.Scene(), renderer, plane);
    vanity.setNightFactor(1);
    const u = (plane.material as unknown as { uniforms: VanityMirrorUniforms }).uniforms;
    expect(u.photoGain.value).toBe(mirrorGlassLook(1).photoGain);
  });

  it('the WebGL twins encode their linear output, as the WebGPU ones do', () => {
    for (const mat of [createRearviewMirrorGlslMaterial(), createVanityMirrorGlslMaterial(new THREE.Texture())]) {
      expect(mat.fragmentShader).toMatch(/gl_FragColor = [^;]+;\s+#include <colorspace_fragment>/);
    }
  });
});
