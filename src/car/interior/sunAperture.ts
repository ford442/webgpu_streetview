/**
 * Where the car body lets the sun in.
 *
 * The cabin's sun is one directional light with no shadow map, so it used to
 * shine through the steel roof: at noon every seat, the console and the floor
 * took full sun from above. The cabin is a box with a known glasshouse, so the
 * shadow is a formula: follow the ray from a surface towards the sun and see
 * whether it leaves through a window or through the body.
 *
 * Car-body space, metres; the rig never yaws, so that is world space too. Kept
 * Three-free: `sunReachesCabin` is the reference for the TSL twin in
 * `cabinTslMaterials.ts`, which is what the WebGPU cabin draws.
 */
export const SUN_APERTURE = {
  /** Inner face of the doors. */
  sideX: 0.96,
  /** Windshield, at the pillars. */
  frontZ: -0.88,
  /** Rear glass. */
  rearZ: 0.62,
  /** Lower edge of each opening: door tops, the crown of the dash roll, the front seat backs. */
  sideSill: 1.03,
  frontSill: 1.09,
  rearSill: 1.25,
  /** Underside of the roof rail and header. */
  header: 1.56,
  /** Half width of the corner pillars, as the sun sees them. */
  pillarHalf: 0.045,
  /** Softness of a shadow edge, half width. */
  soft: 0.02,
  /** Beside the glass and above this, a surface is outside the car: the side mirrors. */
  outsideY: 1.005,
} as const;

/**
 * Sunlit surfaces, relative to the rig's sun level. That level was set for a sun
 * that flooded the whole cabin; as patches it has to stand clear of the shade.
 */
export const SUN_PATCH_GAIN = 1.6;

/**
 * Share of the sun that is left in the shade: what the lit patches throw back
 * into the cabin. Without it the shade has only the pano's sky, and goes navy.
 * A lamp for this burned an orange spot into the console next to it.
 */
export const SUN_SHADE_LEVEL = 0.14;

/** How far (m) the roof has dropped when it no longer shades the cabin. */
const ROOF_CLEAR_DROP = 0.3;

/** 1 = roof up and shading, 0 = folded away. `roofY` is `roofGroup.position.y`. */
export function roofShade(roofY: number, hasRoof: boolean): number {
  if (!hasRoof) return 0;
  return Math.max(0, Math.min(1, 1 + roofY / ROOF_CLEAR_DROP));
}

function smoothstep(lo: number, hi: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
}

type Vec3 = readonly [number, number, number];

/**
 * Whether the sun reaches a surface outside the side glass without crossing the
 * cabin. The windows are followed from the inside, so with the sun on the car's
 * axis the ray from one mirror was sent across the cabin to the far window and
 * stopped at the roof, and that housing went darker than its twin.
 */
function clearOfCabin(p: Vec3, sun: Vec3): boolean {
  const a = SUN_APERTURE;
  const past = Math.abs(p[0]) - a.sideX;
  if (past < 0.005 || p[1] < a.outsideY) return false;
  if (p[0] * sun[0] >= 0) return true;
  const t = past / Math.max(Math.abs(sun[0]), 1e-4);
  const z = p[2] + sun[2] * t;
  return p[1] + sun[1] * t > a.header || z < a.frontZ || z > a.rearZ;
}

/**
 * Share (0–1) of the direct sun that reaches `p`. `sun` points towards the sun
 * and is normalised; `roof` is `roofShade`.
 */
export function sunReachesCabin(p: Vec3, sun: Vec3, roof: number): number {
  if (clearOfCabin(p, sun)) return 1;
  const a = SUN_APERTURE;
  const [px, py, pz] = p;
  const sx = sun[0] >= 0 ? 1 : -1;
  const ahead = sun[2] < 0;
  const wallX = a.sideX * sx;
  const wallZ = ahead ? a.frontZ : a.rearZ;

  // Distance along the ray to each wall it is heading for. Past the wall
  // already (mirrors, wipers, the front of the dash) it leaves at once.
  const tx = Math.max(0, (wallX - px) / (sx * Math.max(Math.abs(sun[0]), 1e-4)));
  const tz = Math.max(0, (wallZ - pz) / ((ahead ? -1 : 1) * Math.max(Math.abs(sun[2]), 1e-4)));
  const exitY = py + sun[1] * Math.min(tx, tz);

  const sill = tx < tz ? a.sideSill : ahead ? a.frontSill : a.rearSill;
  const overSill = smoothstep(sill - a.soft, sill + a.soft, exitY);
  const underHeader = 1 - smoothstep(a.header - a.soft, a.header + a.soft, exitY) * roof;

  // The corner pillar between the two walls: how far the ray passes from it in plan.
  const planLength = Math.max(Math.hypot(sun[0], sun[2]), 1e-4);
  const miss = Math.abs((wallX - px) * sun[2] - (wallZ - pz) * sun[0]) / planLength;
  const beforePillar = Math.min(tx, tz) > 0 ? 1 : 0;
  const pillar =
    (1 - smoothstep(a.pillarHalf - a.soft, a.pillarHalf + a.soft, miss)) *
    beforePillar *
    (1 - smoothstep(a.header - a.soft, a.header + a.soft, exitY));

  return overSill * underHeader * (1 - pillar);
}
