import * as THREE from 'three';
import {
  createDashboardGlowGlslMaterial,
  createDashboardGlowUniforms,
  type DashboardGlowUniforms,
} from '../../shaders/dashboardGlow';
import { getCabinMaterialBackend } from './cabinMaterialBackend';
import { getCabinTslApi } from './cabinTslRegistry';

export type CabinGlowKind = 'dial' | 'strip' | 'edge' | 'dome';

const GLOW_MESH_NAMES: Record<CabinGlowKind, string> = {
  dial: 'cabinDialGlow',
  strip: 'cabinStripGlow',
  edge: 'cabinEdgeWash',
  dome: 'cabinDomeGlow',
};

export interface CabinGlowSprite {
  mesh: THREE.Mesh;
  kind: CabinGlowKind;
  uniforms: DashboardGlowUniforms | null;
  baseColor: THREE.Color;
}

/**
 * Peak linear-light add for a ramp `level` of 1 (cabinLightingRamps). Both paths
 * add `colour × gain × level` at the source, so a quality change does not change
 * how bright a halo is, and the ramp curves stay the single source of *when* it lifts.
 */
export const GLOW_GAIN = 0.45;
/** Breathing amplitude of the shader halo; 0 under reduced motion. */
const GLOW_PULSE_AMOUNT = 0.08;

/** How far a ring halo reaches outside its ring and inside it, metres. */
const RING_GLOW_OUTER = 0.04;
const RING_GLOW_INNER = 0.02;

/**
 * Halo strength (0-1) at `r` metres from the centre of a quad reaching `reach`
 * metres. (1 − d²)²: flat over the source, and a tail that reaches zero with no
 * slope. The add is linear light, where a straight ramp to black ends in a
 * visible rim. With a `ringRadius` the source is a lit ring, not the centre: the
 * light peaks on it and falls off both ways, faster over the dial face inside,
 * which has its own markings to show.
 */
export function haloProfile(r: number, reach: number, ringRadius = 0): number {
  const span = ringRadius <= 0 ? reach : r < ringRadius ? RING_GLOW_INNER : RING_GLOW_OUTER;
  const d = Math.min(1, Math.abs(r - ringRadius) / span);
  return (1 - d * d) ** 2;
}

/** Side of the square quad that holds a ring's whole halo. */
export function ringGlowSize(ringRadius: number): number {
  return (ringRadius + RING_GLOW_OUTER) * 2;
}

/**
 * Radial gradient (`haloProfile`) for the Medium quad's alphaMap, so the additive
 * add falls off toward the quad edge instead of stopping at a hard square.
 * One texture per sprite: `disposeCarInteriorResources` disposes `alphaMap`
 * per material, so a module-shared texture would die on the first teardown.
 * Returns null where there is no 2D canvas (jsdom) — the quad still works,
 * just without the falloff.
 */
function radialAlphaTexture(reach: number, ringRadius: number): THREE.CanvasTexture | null {
  // A ring's falloff is a few texels of a 64 px map; the centre pool is not.
  const size = ringRadius > 0 ? 128 : 64;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  const stops = ringRadius > 0 ? 32 : 12;
  for (let i = 0; i <= stops; i++) {
    const r = i / stops;
    const v = Math.round(255 * haloProfile(r * reach, reach, ringRadius));
    grad.addColorStop(r, `rgb(${v}, ${v}, ${v})`);
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

function additiveBasic(color: THREE.Color, alphaMap: THREE.Texture | null): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0,
    alphaMap,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}

function additiveGlow(
  color: THREE.Color,
  reducedMotion: boolean,
  ringRadius: number,
): { material: THREE.Material; uniforms: DashboardGlowUniforms } {
  const uniforms = createDashboardGlowUniforms();
  uniforms.glowColor.value.copy(color);
  uniforms.intensity.value = 0;
  uniforms.pulseAmount.value = reducedMotion ? 0 : GLOW_PULSE_AMOUNT;
  uniforms.pulseSpeed.value = 1.1;
  // Measured against the dome: the bezel hides the quad out to r 0.12 and the
  // quad ends at r 0.3, where this reaches zero with ~0.4 of the peak left
  // just outside the bezel.
  uniforms.glowRadius.value = ringRadius > 0 ? RING_GLOW_OUTER : 0.3;
  uniforms.ringRadius.value = ringRadius;
  uniforms.falloff.value = 1.3;
  const backend = getCabinMaterialBackend();
  const tsl = backend === 'webgpu' ? getCabinTslApi() : undefined;
  const material = tsl
    ? tsl.createDashboardGlowMaterial(uniforms)
    : createDashboardGlowGlslMaterial(uniforms);
  return { material, uniforms: (tsl ? material.uniforms : uniforms) as DashboardGlowUniforms };
}

/**
 * Soft additive quad around a gauge ring, an accent strip or the dome fixture.
 * Medium: MeshBasicMaterial with a radial alphaMap. High: dashboardGlow shader /
 * TSL twin (tight radius). Parent to the interior group so glow stays in
 * car-body space. `ringRadius` (metres) puts the peak on a ring that size; the
 * quad must be square then (`ringGlowSize`).
 */
export function createCabinGlowSprite(opts: {
  kind: CabinGlowKind;
  color: number;
  width: number;
  height: number;
  useShader: boolean;
  reducedMotion: boolean;
  ringRadius?: number;
}): CabinGlowSprite {
  const color = new THREE.Color(opts.color);
  const ringRadius = opts.ringRadius ?? 0;
  let material: THREE.Material;
  let uniforms: CabinGlowSprite['uniforms'] = null;
  if (opts.useShader) {
    const shader = additiveGlow(color, opts.reducedMotion, ringRadius);
    material = shader.material;
    uniforms = shader.uniforms;
  } else {
    material = additiveBasic(color, radialAlphaTexture(opts.width / 2, ringRadius));
  }
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(opts.width, opts.height), material);
  mesh.name = GLOW_MESH_NAMES[opts.kind];
  mesh.renderOrder = 2;
  mesh.frustumCulled = false;
  return { mesh, kind: opts.kind, uniforms, baseColor: color };
}

/** Vertical falloff for `createCabinEdgeWash`: brightest at the top edge. Null without a 2D canvas. */
function edgeAlphaTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
  for (let i = 0; i <= 12; i++) {
    const v = Math.round(255 * haloProfile(i / 12, 1));
    grad.addColorStop(i / 12, `rgb(${v}, ${v}, ${v})`);
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

/**
 * Additive wash below a long light line: even along its length, gone at the
 * bottom edge. The same quad at Medium and High, since `dashboardGlow` falls off
 * from a point and would light only the middle of a line.
 */
export function createCabinEdgeWash(opts: { color: number; width: number; height: number }): CabinGlowSprite {
  const color = new THREE.Color(opts.color);
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(opts.width, opts.height),
    additiveBasic(color, edgeAlphaTexture()),
  );
  mesh.name = GLOW_MESH_NAMES.edge;
  mesh.renderOrder = 2;
  return { mesh, kind: 'edge', uniforms: null, baseColor: color };
}

/**
 * Per-frame drive from CarInteriorLightingManager (runs after the animator has
 * posed the chassis / roof for this frame). The shader measures its falloff
 * from `glowCenter` in world space, so the sprite re-centres that uniform on
 * itself every call — the chassis yaws and the roof slides, and a halo left at
 * the shader default sits ~2 m from every fixture and renders nothing.
 */
export function setCabinGlowLevel(
  sprite: CabinGlowSprite,
  level: number,
  timeSec: number,
  reducedMotion: boolean,
): void {
  const t = Math.max(0, Math.min(1, level));
  if (sprite.uniforms) {
    sprite.mesh.getWorldPosition(sprite.uniforms.glowCenter.value);
    sprite.uniforms.intensity.value = t * GLOW_GAIN;
    sprite.uniforms.time.value = reducedMotion ? 0 : timeSec;
    sprite.uniforms.pulseAmount.value = reducedMotion ? 0 : GLOW_PULSE_AMOUNT;
    sprite.mesh.visible = t > 0.02;
    return;
  }
  const mat = sprite.mesh.material as THREE.MeshBasicMaterial;
  mat.opacity = t * GLOW_GAIN;
  sprite.mesh.visible = t > 0.02;
}
