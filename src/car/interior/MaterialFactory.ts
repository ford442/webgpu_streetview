import * as THREE from 'three';
import { type VehicleConfig } from '../VehicleManager';
import { type GPUPerformanceProfile } from './performance';
import { shadeFromSky } from './skyOcclusion';
import { ACCENT_TRIM_ALBEDO_SCALE, cabinGlowScale } from './cabinLightingRamps';

export interface MaterialSet {
  dashboard: THREE.MeshPhysicalMaterial;
  leather: THREE.MeshPhysicalMaterial;
  metal: THREE.MeshPhysicalMaterial;
  frame: THREE.MeshStandardMaterial;
  glass: THREE.MeshStandardMaterial;
  mirror: THREE.MeshStandardMaterial;
  accent: THREE.MeshPhysicalMaterial;
  chrome: THREE.MeshPhysicalMaterial;
}

/** Darkest texel of the dash grain (0–255); the grain is a ~±10% albedo modulation. */
const DASH_GRAIN_MIN = 208;

/**
 * Mean painted leather tones, sRGB 0–255 (the leather map carries the colour;
 * the material colour stays white). Linear red ~0.085 for the brown and ~0.035
 * for the Cortianics charcoal: dark leather the sun can still model.
 */
const LEATHER_BROWN = [82, 58, 44] as const;
const LEATHER_CHARCOAL = [53, 54, 57] as const;

/** Generate a procedural canvas texture */
function canvasTexture(
  size: number,
  draw: (ctx: CanvasRenderingContext2D) => void
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  draw(ctx);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/**
 * Convert a tiling height field into a tangent-space normal map
 * (Sobel filter, wrapped edges so the texture stays seamless).
 */
function normalMapFromHeight(
  size: number,
  height: Float32Array,
  strength: number
): THREE.CanvasTexture {
  return canvasTexture(size, (ctx) => {
    const img = ctx.createImageData(size, size);
    const d = img.data;
    const h = (x: number, y: number) =>
      height[((y + size) % size) * size + ((x + size) % size)]!;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx =
          (h(x + 1, y - 1) + 2 * h(x + 1, y) + h(x + 1, y + 1)) -
          (h(x - 1, y - 1) + 2 * h(x - 1, y) + h(x - 1, y + 1));
        const dy =
          (h(x - 1, y + 1) + 2 * h(x, y + 1) + h(x + 1, y + 1)) -
          (h(x - 1, y - 1) + 2 * h(x, y - 1) + h(x + 1, y - 1));
        const nx = -dx * strength;
        const ny = -dy * strength;
        const len = Math.sqrt(nx * nx + ny * ny + 1);
        const i = (y * size + x) * 4;
        d[i] = ((nx / len) * 0.5 + 0.5) * 255;
        d[i + 1] = ((ny / len) * 0.5 + 0.5) * 255;
        d[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
        d[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  });
}

const LEATHER_TEX = 256;
/** Pebbles across the tile: ~3.5 mm each at `LEATHER_TILE_M`. */
const LEATHER_PEBBLES = 52;
/** Sobel gain for the grain. Low on purpose: steep creases flip to black under grazing light. */
const LEATHER_NORMAL_STRENGTH = 0.05;

let leatherGrain: Float32Array | null = null;

/**
 * Pebbled leather height, 0 (crease) to 1 (pebble): distance to the nearest
 * cell border of a jittered grid. Seeded and wrapped, so it tiles and every
 * cabin gets the same hide; built once per session.
 */
function leatherHeightField(): Float32Array {
  if (leatherGrain) return leatherGrain;
  const size = LEATHER_TEX;
  const cells = LEATHER_PEBBLES;
  // Fixed-seed LCG: two jitters per cell.
  let seed = 0x2f6e2b1;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  const jitter = Float32Array.from({ length: cells * cells * 2 }, () => 0.02 + 0.96 * rand());
  const field = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = (x / size) * cells;
      const py = (y / size) * cells;
      const cx = Math.floor(px);
      const cy = Math.floor(py);
      let near = Infinity;
      let next = Infinity;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const c = (((cy + oy + cells) % cells) * cells + ((cx + ox + cells) % cells)) * 2;
          const dist = Math.hypot(cx + ox + jitter[c]! - px, cy + oy + jitter[c + 1]! - py);
          if (dist < near) {
            next = near;
            near = dist;
          } else if (dist < next) {
            next = dist;
          }
        }
      }
      const t = Math.min(1, (next - near) / 0.55);
      field[y * size + x] = t * (2 - t);
    }
  }
  leatherGrain = field;
  return field;
}

/** Brushed-metal roughness map: fine horizontal streaks over a polished base. */
function brushedMetalRoughnessTexture(size: number): THREE.CanvasTexture {
  return canvasTexture(size, (ctx) => {
    const img = ctx.createImageData(size, size);
    const d = img.data;
    for (let y = 0; y < size; y++) {
      const streak = 110 + Math.random() * 50;
      for (let x = 0; x < size; x++) {
        const v = streak + (Math.random() - 0.5) * 16;
        const i = (y * size + x) * 4;
        d[i] = d[i + 1] = d[i + 2] = Math.max(80, Math.min(190, v));
        d[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  });
}

// ---------------------------------------------------------------------------
// Cabin glow registry: every emissive trim/backlight material registers its
// authored base intensity here, and the lighting manager scales them all with
// one call per frame — accent strips brighten at night, button backlights
// come up with the headlights, and the whole set breathes together. No extra
// lights are involved; it's pure emissive modulation.
// ---------------------------------------------------------------------------

interface GlowEntry {
  material: THREE.MeshStandardMaterial;
  base: number;
}

let glowRegistry: GlowEntry[] = [];

/** Drop all registered glow materials (call before rebuilding an interior). */
export function resetGlowRegistry(): void {
  glowRegistry = [];
}

/** Register an emissive material whose glow should follow cabin state. */
export function registerGlowMaterial(
  material: THREE.MeshStandardMaterial,
  baseIntensity: number
): void {
  glowRegistry.push({ material, base: baseIntensity });
}

/** Base emissive of the shared `materials.accent` (shifter knob, stalk tips).
 *  Kept under the bezel rings: a 0.2 base turned the knob into a green bulb. */
export const ACCENT_TRIM_GLOW_BASE = 0.1;

/** Registry base for an accent piece: the neon theme lifts every accent 1.6x. */
export function accentGlowBase(config: VehicleConfig, emissiveIntensity: number): number {
  return emissiveIntensity * (config.theme === 'neon' ? 1.6 : 1);
}

/**
 * Start the registry for a (re)built interior. `createMaterials` runs before
 * the builders and registers the shared accent material; the reset here would
 * silently drop it, leaving the shifter knob and stalk tip at a fixed glow
 * while every other accent piece ramps with night — so the shared pieces are
 * re-registered as part of the reset.
 */
export function beginCabinGlowRegistry(
  config: VehicleConfig,
  shared: { accent?: THREE.MeshStandardMaterial }
): void {
  resetGlowRegistry();
  if (shared.accent) {
    registerGlowMaterial(shared.accent, accentGlowBase(config, ACCENT_TRIM_GLOW_BASE));
  }
}

/**
 * Scale every registered glow material for the current cabin state.
 * @param night        0-1 effective night factor
 * @param headlightsOn instrument/backlight bump when the lights are on
 * @param breathe      small ±modulation for the ambient breathing effect
 */
export function setCabinGlowState(
  night: number,
  headlightsOn: boolean,
  breathe: number
): void {
  const scale = cabinGlowScale(night, headlightsOn, breathe);
  for (const entry of glowRegistry) {
    entry.material.emissiveIntensity = entry.base * scale;
  }
}

/**
 * Daylight colour of accent trim: the accent, darkened in linear space to a
 * smoked tint (`ACCENT_TRIM_ALBEDO_SCALE`). Hue survives, saturation-as-paint
 * does not — the full accent is reserved for the emissive term.
 */
function accentTrimAlbedo(accentHex: number): THREE.Color {
  return new THREE.Color(accentHex).multiplyScalar(ACCENT_TRIM_ALBEDO_SCALE);
}

/**
 * Lacquered accent trim material. Clearcoat gives the pieces a sharp
 * reflection of the panorama environment on top of a dark accent-tinted base
 * (`accentTrimAlbedo`), and the emissive term — the full accent — makes the
 * trim read as ambient accent lighting once the night ramp raises it. Callers pass
 * different `emissiveIntensity` values so trim pieces vary in glow (bezels
 * brighter than long strips); the neon theme boosts all of them. Each accent
 * material joins the glow registry so cabin state modulates it.
 */
export function createAccentMaterial(
  config: VehicleConfig,
  emissiveIntensity: number
): THREE.MeshPhysicalMaterial {
  const accentHex = parseInt(config.accentColor.replace('#', '0x'));
  const base = accentGlowBase(config, emissiveIntensity);
  const material = new THREE.MeshPhysicalMaterial({
    color: accentTrimAlbedo(accentHex),
    // Smoked lacquer, not chrome or neon paint: the emissive term is the
    // light, clearcoat is the lacquer that catches the pano.
    roughness: 0.42,
    metalness: 0.12,
    emissive: accentHex,
    emissiveIntensity: base,
    envMapIntensity: 0.55,
    clearcoat: 0.85,
    clearcoatRoughness: 0.2,
    side: THREE.DoubleSide,
  });
  registerGlowMaterial(material, base);
  return material;
}

/** Create all interior materials from vehicle config + GPU profile */
export function createMaterials(
  config: VehicleConfig,
  gpuProfile: GPUPerformanceProfile
): MaterialSet {
  const detailMaps = gpuProfile.name !== 'low';
  const clinical = config.theme === 'clinical';
  const cortianics = config.type === 'cortianics';

  // Leather colour: the tone, a little darker in the creases of the same grain
  // the normal map embosses. UVs are in tiles (`leatherTrim.ts`), so no repeat.
  const leatherTone = cortianics ? LEATHER_CHARCOAL : LEATHER_BROWN;
  const grain = leatherHeightField();
  const leatherTex = canvasTexture(LEATHER_TEX, (ctx) => {
    const img = ctx.createImageData(LEATHER_TEX, LEATHER_TEX);
    const data = img.data;
    for (let i = 0; i < grain.length; i++) {
      const shade = 0.86 + 0.18 * grain[i]!;
      data[i * 4] = leatherTone[0] * shade;
      data[i * 4 + 1] = leatherTone[1] * shade;
      data[i * 4 + 2] = leatherTone[2] * shade;
      data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  });
  // Painted as an sRGB colour. Untagged, three samples it as linear data and the
  // leather comes out ~4x too bright (0.32, not 0.085): pale plaid seats by day,
  // a cream slab under the dome lamp at night.
  leatherTex.colorSpace = THREE.SRGBColorSpace;
  leatherTex.anisotropy = gpuProfile.name === 'high' ? 8 : 4;

  const leatherNormalTex = detailMaps
    ? normalMapFromHeight(LEATHER_TEX, grain, LEATHER_NORMAL_STRENGTH)
    : null;

  // Dashboard soft-touch grain. `map` multiplies the material colour, so this
  // has to sit near white and only modulate it: the old 0–8/255 noise scaled
  // the albedo by ~0.016, leaving the dash with no diffuse term at all (it only
  // ever showed Fresnel reflections, and was pure black at night). A factor, not
  // a colour, so it stays untagged (linear), unlike the leather map.
  const dashTex = canvasTexture(128, (ctx) => {
    const img = ctx.createImageData(128, 128);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      d[i] = d[i + 1] = d[i + 2] = DASH_GRAIN_MIN + ((Math.random() * (255 - DASH_GRAIN_MIN)) | 0);
      d[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  });
  dashTex.repeat.set(4, 4);

  let dashNormalTex: THREE.CanvasTexture | null = null;
  if (detailMaps) {
    const noise = new Float32Array(128 * 128);
    for (let i = 0; i < noise.length; i++) noise[i] = Math.random();
    dashNormalTex = normalMapFromHeight(128, noise, 0.35);
    dashNormalTex.repeat.set(4, 4);
  }

  // Albedos are real black-plastic values (linear ~0.02–0.04), not the old
  // 0x1a1a1a (~0.010): at that level neither the sun nor the pano IBL could
  // model the dash, and at night nothing short of an emitter showed on it.
  const dashboardColors: Record<string, number> = {
    dark: 0x343438,
    light: 0x3e3e42,
    neon: 0x0a0a1a,
    // Cool instrument-bay grey (linear ~0.3): pale plastic, not paper. At
    // 0xb4bcc0 (~0.5) the dash was as bright as the sky by day.
    clinical: 0x8f989c,
  };
  const dashColor = cortianics
    ? 0x24262a
    : dashboardColors[config.theme] ?? dashboardColors.dark!;

  // Soft-touch dash: near-dielectric with a faint sheen so grazing light
  // picks up the matte-plastic look; the clinical theme is a smoother satin. Not gloss:
  // a flat gloss dash mirrors the dash spill light as a blown-out white disc.
  // Clearcoat + IBL intensity let the pano and cluster actually highlight
  // the dash instead of reading as unlit boxes.
  const dashboard = new THREE.MeshPhysicalMaterial({
    color: dashColor,
    map: clinical ? null : dashTex,
    normalMap: clinical ? null : dashNormalTex,
    normalScale: new THREE.Vector2(0.4, 0.4),
    // Soft-touch, not chalk: roughness high enough to kill mirror highlights,
    // clearcoat low enough that the pano and cluster still catch the top.
    roughness: clinical ? 0.46 : 0.56,
    metalness: clinical ? 0.08 : 0.04,
    clearcoat: clinical ? 0.4 : 0.34,
    clearcoatRoughness: clinical ? 0.4 : 0.36,
    sheen: clinical ? 0 : 0.16,
    sheenRoughness: 0.7,
    sheenColor: new THREE.Color(clinical ? 0xd5dee6 : 0x5c5c62),
    envMapIntensity: clinical ? 0.7 : 0.82,
    side: THREE.DoubleSide,
  });

  const leather = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: leatherTex,
    normalMap: leatherNormalTex,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughness: cortianics ? 0.5 : clinical ? 0.5 : 0.52,
    metalness: 0,
    clearcoat: cortianics ? 0.28 : clinical ? 0.2 : 0.22,
    clearcoatRoughness: cortianics ? 0.32 : clinical ? 0.35 : 0.4,
    sheen: cortianics ? 0.48 : 0.36,
    sheenRoughness: 0.5,
    // Sheen was near-black, so grazing light never showed. Warm tan on the
    // sedan, cool grey in the lab, muted on the GT.
    sheenColor: new THREE.Color(cortianics ? 0x9a9078 : clinical ? 0xd5dee6 : 0xc4a07a),
    side: THREE.DoubleSide,
  });
  shadeFromSky(leather, 'seat', config.hasRoof);

  // Brushed metal: streaked roughness map breaks up reflections along the grain.
  const metal = new THREE.MeshPhysicalMaterial({
    color: clinical ? 0xd4d4d4 : 0x969696,
    roughness: detailMaps ? 1.0 : 0.45,
    roughnessMap: detailMaps ? brushedMetalRoughnessTexture(128) : null,
    metalness: 0.82,
    envMapIntensity: 0.85,
    side: THREE.DoubleSide,
  });

  const frame = new THREE.MeshStandardMaterial({
    color: clinical ? 0x8a9298 : 0x222226,
    roughness: clinical ? 0.48 : 0.78,
    metalness: 0,
    envMapIntensity: clinical ? 0.45 : 0.42,
    side: THREE.DoubleSide,
  });

  const glass = new THREE.MeshStandardMaterial({
    color: 0x99b8cc,
    roughness: 0.08,
    metalness: 0.6,
    transparent: true,
    opacity: 0.45,
    envMapIntensity: 1.2,
    side: THREE.FrontSide,
  });

  const mirror = new THREE.MeshStandardMaterial({
    color: 0xe0e8ec,
    roughness: 0.04,
    metalness: 1,
    envMapIntensity: 1.5,
    side: THREE.FrontSide,
  });

  const accent = createAccentMaterial(config, ACCENT_TRIM_GLOW_BASE);

  // Polished chrome for vent surrounds, rings, handles.
  const chrome = new THREE.MeshPhysicalMaterial({
    color: 0xd0d0d0,
    roughness: 0.18,
    metalness: 1,
    clearcoat: 0.55,
    clearcoatRoughness: 0.2,
    envMapIntensity: 0.85,
  });

  return { dashboard, leather, metal, frame, glass, mirror, accent, chrome };
}
