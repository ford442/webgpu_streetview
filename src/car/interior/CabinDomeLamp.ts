import * as THREE from 'three';
import { createCabinGlowSprite, type CabinGlowSprite } from './CabinEmitterGlow';

/** Lamp centre on the headliner (x, z). `LightingBuilder`'s dome spot hangs at the same point. */
export const DOME_LAMP = { x: 0, z: 0.3 } as const;
/** Lens radius. The bezel overlaps its rim, so the lit disc ends in trim, not in a cut edge. */
const DOME_LENS_RADIUS = 0.11;
/** Lamp colour: a warm bulb, matching the dome spot. */
const DOME_LAMP_COLOR = 0xffe8b0;
/** The same light after the brown leather has had it: warmer, so the roof does not go olive. */
const BOUNCE_COLOR = 0xffd6a4;

const LENS_SAG = 0.014;
const BEZEL_TUBE = 0.009;
/** Side of the halo quad. Its middle is hidden by the lamp; only the ring outside the bezel shows. */
const HALO_SIZE = 0.6;
/** Distance (m) from the lamp at which the headliner bounce has halved. */
const BOUNCE_HALF_DISTANCE = 0.6;

/** Lens brightness across the diffuser: 1 over the bulb, dimmer at the rim (`t` = 0 centre … 1 rim). */
export function domeLensProfile(t: number): number {
  const r = Math.max(0, Math.min(1, t));
  return 1 - 0.5 * r * r;
}

/** Headliner bounce at `distance` metres from the lamp, relative to the pool's centre. */
export function headlinerBounceProfile(distance: number): number {
  const d = distance / BOUNCE_HALF_DISTANCE;
  return 1 / (1 + d * d);
}

/**
 * Greyscale emissive map from a linear `value(u, v)`, stored sRGB so the dark
 * end keeps its steps. `grain` (0–1) breaks up the 8-bit rings a slow ramp
 * would show on a dark cabin. Null where there is no 2D canvas (jsdom).
 */
function emissiveMap(
  size: number,
  value: (u: number, v: number) => number,
  grain = 0,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx?.createImageData(size, size);
  if (!ctx || !img) return null;
  const c = new THREE.Color();
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Canvas row 0 is v = 1 (flipY).
      const lit = value((x + 0.5) / size, 1 - (y + 0.5) / size) * (1 + (Math.random() - 0.5) * grain);
      const s = c.setScalar(Math.max(0, Math.min(1, lit))).convertLinearToSRGB().r * 255;
      const i = (y * size + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = s;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Give a headliner material the dome's bounce: light off the seats and floor
 * that reaches the roof the lamp itself cannot light (it points down). It is
 * emissive, so it costs no light and works at every quality tier. `width` /
 * `depth` are the roof box's size, whose underside maps u → x and v → z.
 * Intensity starts at 0; `headlinerBounceLevel` drives it.
 */
export function applyHeadlinerBounce(
  material: THREE.MeshStandardMaterial,
  width: number,
  depth: number,
): void {
  material.emissive.setHex(BOUNCE_COLOR);
  material.emissiveIntensity = 0;
  material.emissiveMap = emissiveMap(256, (u, v) => {
    const x = (u - 0.5) * width - DOME_LAMP.x;
    const z = (v - 0.5) * depth - DOME_LAMP.z;
    return headlinerBounceProfile(Math.hypot(x, z));
  }, 0.12);
}

/** Shallow downward cap with planar UVs, so the lens map is radial. */
function lensGeometry(radius: number, sag: number, segments: number): THREE.BufferGeometry {
  const sphereRadius = (radius ** 2 + sag ** 2) / (2 * sag);
  const cap = new THREE.SphereGeometry(
    sphereRadius, segments, 6, 0, Math.PI * 2, 0, Math.asin(radius / sphereRadius),
  );
  cap.translate(0, sag - sphereRadius, 0);
  cap.rotateX(Math.PI);
  const pos = cap.getAttribute('position');
  const uv = cap.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, 0.5 + pos.getX(i) / (2 * radius), 0.5 + pos.getZ(i) / (2 * radius));
  }
  return cap;
}

/** Unlit lens; `CarInteriorLightingManager` raises `emissiveIntensity` with the dome toggle. */
function lensMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    // Dark smoked lens. A cream albedo stays a pale disc when the
    // lamp is off, because the dash spill still lights it.
    color: 0x2a241c,
    emissive: DOME_LAMP_COLOR,
    emissiveIntensity: 0,
    emissiveMap: emissiveMap(64, (u, v) => domeLensProfile(Math.hypot(u - 0.5, v - 0.5) * 2)),
    roughness: 0.42,
    metalness: 0.02,
  });
}

function bezelMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: 0x2b2b2f, roughness: 0.55, envMapIntensity: 0.4 });
}

/**
 * The overhead lamp: a bezel and a diffuser lens on the headliner, with the
 * additive halo on the headliner *behind* them. (The halo used to hang below
 * the disc and add to it, which clipped the lens into one flat pale slab.)
 * Everything hangs from `headlinerY`, the underside of the vehicle's roof.
 */
export function buildDomeLamp(opts: {
  mount: THREE.Group;
  headlinerY: number;
  quality: 'high' | 'medium' | 'low';
  reducedMotion: boolean;
}): { lens: THREE.Mesh; glowSprites: CabinGlowSprite[] } {
  const { mount, headlinerY, quality, reducedMotion } = opts;

  const lens = new THREE.Mesh(lensGeometry(DOME_LENS_RADIUS, LENS_SAG, 48), lensMaterial());
  lens.name = 'domeLens';
  lens.position.set(DOME_LAMP.x, headlinerY - 0.003, DOME_LAMP.z);
  // Layer 1, which the cabin camera enables (see CarInteriorBootstrap).
  lens.layers.set(1);
  mount.add(lens);

  const bezel = new THREE.Mesh(
    new THREE.TorusGeometry(DOME_LENS_RADIUS + BEZEL_TUBE * 0.6, BEZEL_TUBE, 8, 48),
    bezelMaterial(),
  );
  bezel.name = 'domeBezel';
  bezel.rotation.x = Math.PI / 2;
  bezel.position.set(DOME_LAMP.x, headlinerY, DOME_LAMP.z);
  mount.add(bezel);

  if (quality === 'low') return { lens, glowSprites: [] };

  const halo = createCabinGlowSprite({
    kind: 'dome',
    color: DOME_LAMP_COLOR,
    width: HALO_SIZE,
    height: HALO_SIZE,
    useShader: quality === 'high',
    reducedMotion,
  });
  halo.mesh.position.set(DOME_LAMP.x, headlinerY - 0.002, DOME_LAMP.z);
  halo.mesh.rotation.set(-Math.PI / 2, 0, 0);
  mount.add(halo.mesh);
  return { lens, glowSprites: [halo] };
}

/** Map-lamp pod on the windshield header (`CarInteriorGlazingBuilder`'s top bar, underside y 1.57). */
const HEADER_POD = { y: 1.56, z: -0.845, w: 0.27, h: 0.03, d: 0.09 } as const;
/** The pod's face turns this far from straight down toward the seats (radians). */
const HEADER_POD_TILT = 0.6;
const HEADER_LENS = { x: 0.085, radius: 0.034, sag: 0.006 } as const;

/**
 * The dome lamp of a car without a roof: twin map lamps on the windshield
 * header, either side of the mirror stem, with the switch between them. An open
 * car has no headliner to carry the big lens, so the dome button used to light
 * the cabin from an empty sky. The lenses share one material, so the lighting
 * manager drives both through `lens`.
 *
 * No halo quad and no headliner bounce: there is only sky behind the header, and
 * an additive card would hang in it. `LightingBuilder`'s dome spot is not moved
 * either. It stands for the light the seats throw back as well as the lamps, and
 * from the header it would burn the dash top 0.4 m below.
 */
export function buildHeaderLamp(mount: THREE.Group, switchMesh: THREE.Mesh): THREE.Mesh {
  const pod = new THREE.Group();
  pod.name = 'headerLamp';
  pod.position.set(0, HEADER_POD.y, HEADER_POD.z);
  pod.rotation.x = -HEADER_POD_TILT;
  mount.add(pod);

  const trim = bezelMaterial();
  const housing = new THREE.Mesh(new THREE.BoxGeometry(HEADER_POD.w, HEADER_POD.h, HEADER_POD.d), trim);
  housing.name = 'headerLampHousing';
  pod.add(housing);

  const face = -HEADER_POD.h / 2;
  const lensMat = lensMaterial();
  const lensGeo = lensGeometry(HEADER_LENS.radius, HEADER_LENS.sag, 32);
  const bezelGeo = new THREE.TorusGeometry(HEADER_LENS.radius + 0.002, 0.004, 8, 32);
  const [lens] = [HEADER_LENS.x, -HEADER_LENS.x].map((x) => {
    const mesh = new THREE.Mesh(lensGeo, lensMat);
    mesh.name = 'domeLens';
    mesh.position.set(x, face - 0.001, 0);
    mesh.layers.set(1);
    const bezel = new THREE.Mesh(bezelGeo, trim);
    bezel.name = 'domeBezel';
    bezel.rotation.x = Math.PI / 2;
    bezel.position.set(x, face, 0);
    pod.add(mesh, bezel);
    return mesh;
  });

  // Clear of the mirror stem, which comes through the middle of the pod.
  switchMesh.position.set(0.032, face - 0.003, 0);
  pod.add(switchMesh);
  return lens!;
}
