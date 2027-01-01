import * as THREE from 'three';
import { getCabinMaterialBackend } from './cabinMaterialBackend';
import { skyVisibility, type CabinDepth } from './cabinLightingRamps';

/**
 * Tell a cabin material how much of the sky its surface can see.
 *
 * The pano IBL and the hemisphere light know nothing about the car body: an
 * up-facing footwell got the same open sky as the dash top, so the floor, mats
 * and console came out navy by day. `envMapIntensity` cannot fix that, because
 * three ignores it for `scene.environment` (see `PanoEnvironment`). `aoMap`
 * scales every indirect term (diffuse, specular, clearcoat, sheen) on both
 * cabin backends and leaves the sun, the lamps and emissives alone.
 *
 * One black texel per material: the level lives in `aoMapIntensity`, and the
 * material's own dispose sweep can free the texture without touching another.
 *
 * The `?cabin=webgl` fallback only. The WebGPU cabin works the level out per
 * fragment (`skyAperture.ts`), and the two would multiply.
 */
export function shadeFromSky<T extends THREE.MeshStandardMaterial>(
  material: T,
  depth: CabinDepth,
  hasRoof: boolean,
): T {
  if (getCabinMaterialBackend() === 'webgpu') return material;
  const texel = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  texel.needsUpdate = true;
  material.aoMap = texel;
  material.aoMapIntensity = 1 - skyVisibility(depth, hasRoof);
  return material;
}
