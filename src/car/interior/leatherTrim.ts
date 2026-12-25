import * as THREE from 'three';
import { type VehicleConfig } from '../VehicleManager';

/**
 * Leather is one hide at one scale. `BoxGeometry` maps every face to 0–1, so a
 * shared texture was squeezed to fit whatever it landed on: the same grain ran
 * 0.17 m per tile across a seat and 3 cm across its edge, which read as
 * corduroy. These helpers put leather UVs in metres instead, and sew the seams
 * where a panel has an edge rather than baking them into the repeating tile.
 */

/** Side of one leather texture tile on the car, metres (256 px, so ~0.7 mm a texel). */
export const LEATHER_TILE_M = 0.18;

/** Box faces, in `BoxGeometry`'s own order. */
type BoxFace = 'px' | 'nx' | 'py' | 'ny' | 'pz' | 'nz';
const FACE_ORDER: readonly BoxFace[] = ['px', 'nx', 'py', 'ny', 'pz', 'nz'];

/** Seam inset from the panel edge, stitch length, stitch pitch and thread width, metres. */
const SEAM_INSET = 0.014;
const STITCH_LENGTH = 0.008;
const STITCH_PITCH = 0.013;
const THREAD_WIDTH = 0.0022;
/** Thread stands this far off the leather, clear of depth fighting. */
const THREAD_LIFT = 0.0012;

export const LEATHER_STITCHING = 'leatherStitching';

interface LeatherBoxData {
  size: [number, number, number];
  seams: readonly BoxFace[];
}

/** A leather-covered box: metric grain, and a stitched seam around each face in `seams`. */
export function leatherBox(
  w: number,
  h: number,
  d: number,
  seams: readonly BoxFace[] = [],
): THREE.BoxGeometry {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.getAttribute('uv');
  // Four vertices a face; u and v run along these extents.
  const extents: Record<BoxFace, [number, number]> = {
    px: [d, h], nx: [d, h], py: [w, d], ny: [w, d], pz: [w, h], nz: [w, h],
  };
  FACE_ORDER.forEach((face, f) => {
    const [su, sv] = extents[face];
    for (let i = f * 4; i < f * 4 + 4; i++) {
      uv.setXY(i, (uv.getX(i) * su) / LEATHER_TILE_M, (uv.getY(i) * sv) / LEATHER_TILE_M);
    }
  });
  geo.userData.leather = { size: [w, h, d], seams } satisfies LeatherBoxData;
  return geo;
}

/** A leather sleeve (the shifter boot) with the same metric grain. */
export function leatherSleeve(rTop: number, rBottom: number, h: number, segments: number): THREE.CylinderGeometry {
  const geo = new THREE.CylinderGeometry(rTop, rBottom, h, segments);
  const uv = geo.getAttribute('uv');
  // Whole tiles around, so the sleeve closes without a visible join.
  const around = Math.max(1, Math.round((Math.PI * (rTop + rBottom)) / LEATHER_TILE_M));
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * around, (uv.getY(i) * h) / LEATHER_TILE_M);
  return geo;
}

/** Centre-to-centre stitch positions along a straight run, symmetric about its middle. */
function stitchRun(length: number): number[] {
  const count = Math.max(0, Math.floor((length - STITCH_LENGTH) / STITCH_PITCH) + 1);
  return Array.from({ length: count }, (_, i) => (i - (count - 1) / 2) * STITCH_PITCH);
}

/** Every stitch of a box's seams, as one flat-quad geometry in the box's space. */
function stitchGeometry({ size: [w, h, d], seams }: LeatherBoxData): THREE.BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const index: number[] = [];
  // Per face: outward normal, half extent along it, and the two in-plane axes (u × v = n).
  const X = new THREE.Vector3(1, 0, 0);
  const Y = new THREE.Vector3(0, 1, 0);
  const Z = new THREE.Vector3(0, 0, 1);
  const frames: Record<BoxFace, { u: THREE.Vector3; v: THREE.Vector3; su: number; sv: number; out: number }> = {
    px: { u: Y, v: Z, su: h, sv: d, out: w / 2 },
    nx: { u: Z, v: Y, su: d, sv: h, out: w / 2 },
    py: { u: Z, v: X, su: d, sv: w, out: h / 2 },
    ny: { u: X, v: Z, su: w, sv: d, out: h / 2 },
    pz: { u: X, v: Y, su: w, sv: h, out: d / 2 },
    nz: { u: Y, v: X, su: h, sv: w, out: d / 2 },
  };
  const p = new THREE.Vector3();
  for (const face of seams) {
    const { u, v, su, sv, out } = frames[face];
    const n = u.clone().cross(v);
    const quad = (cu: number, cv: number, halfU: number, halfV: number) => {
      const base = position.length / 3;
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        p.copy(n).multiplyScalar(out + THREAD_LIFT)
          .addScaledVector(u, cu + a * halfU)
          .addScaledVector(v, cv + b * halfV);
        position.push(p.x, p.y, p.z);
        normal.push(n.x, n.y, n.z);
      }
      index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };
    const eu = su / 2 - SEAM_INSET;
    const ev = sv / 2 - SEAM_INSET;
    for (const side of [-1, 1]) {
      for (const t of stitchRun(eu * 2)) quad(t, side * ev, STITCH_LENGTH / 2, THREAD_WIDTH / 2);
      // Stop short of the corners, which the runs above already turned.
      for (const t of stitchRun(ev * 2 - STITCH_PITCH * 2)) quad(side * eu, t, THREAD_WIDTH / 2, STITCH_LENGTH / 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geo.setIndex(index);
  return geo;
}

/**
 * Sew the seams of every `leatherBox` under `root`: one mesh per part, one
 * thread material for the cabin, parented to the part so a tilting visor keeps
 * its stitching. Plain lit thread, not an emitter — it goes dark with the seat.
 */
export function stitchLeather(root: THREE.Object3D, config: VehicleConfig): void {
  const parts: { mesh: THREE.Mesh; data: LeatherBoxData }[] = [];
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mesh = obj as THREE.Mesh;
    const data = mesh.geometry.userData.leather as LeatherBoxData | undefined;
    if (data?.seams.length) parts.push({ mesh, data });
  });
  if (!parts.length) return;
  const thread = new THREE.MeshStandardMaterial({
    color: config.type === 'cortianics' ? 0xc9a227 : 0xa08a66,
    roughness: 0.8,
    metalness: 0,
    envMapIntensity: 0.3,
  });
  for (const { mesh, data } of parts) {
    const stitches = new THREE.Mesh(stitchGeometry(data), thread);
    stitches.name = LEATHER_STITCHING;
    mesh.add(stitches);
  }
}
