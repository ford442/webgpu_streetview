/**
 * How much of the sky gets into the car body, point by point.
 *
 * The pano IBL and the hemisphere light treat every surface as if it stood in
 * the open. `shadeFromSky` gives whole materials one level each, so a door card
 * was as bright at the sill as under the window, and the dash face and doors
 * had no level at all: flat grey plastic. This is the skylight twin of
 * `sunAperture.ts`: the same glasshouse, summed as the form factor of each
 * window seen from the surface, so light falls off from the glass down.
 *
 * Car-body space, metres, which is world space (the rig never yaws). Kept
 * Three-free: `skyReachesCabin` is the reference for the TSL twin in
 * `cabinTslMaterials.ts` (`createSkyThroughGlassNode`); change both.
 */
import { SUN_APERTURE } from './sunAperture';

type Vec3 = readonly [number, number, number];

interface SkyWindow {
  centre: Vec3;
  half: Vec3;
  /** Axis across the glass (0 = x, 1 = y, 2 = z) and which way is out along it. */
  axis: 0 | 1 | 2;
  out: 1 | -1;
  area: number;
  /** The opening left when the roof is folded away: counts only as far as it is. */
  roof: boolean;
}

function skyWindow(centre: Vec3, half: Vec3, axis: 0 | 1 | 2, out: 1 | -1, roof = false): SkyWindow {
  const [w, h] = half.filter((_, i) => i !== axis) as [number, number];
  return { centre, half, axis, out, area: 4 * w * h, roof };
}

const { sideX, frontZ, rearZ, sideSill, frontSill, rearSill, header } = SUN_APERTURE;
const midZ = (frontZ + rearZ) / 2;
const halfZ = (rearZ - frontZ) / 2;
const midY = (sill: number) => (sill + header) / 2;
const halfY = (sill: number) => (header - sill) / 2;

/** Side windows, windshield, rear glass, and the roof opening. */
export const SKY_WINDOWS: readonly SkyWindow[] = [
  skyWindow([sideX, midY(sideSill), midZ], [0, halfY(sideSill), halfZ], 0, 1),
  skyWindow([-sideX, midY(sideSill), midZ], [0, halfY(sideSill), halfZ], 0, -1),
  skyWindow([0, midY(frontSill), frontZ], [sideX, halfY(frontSill), 0], 2, -1),
  skyWindow([0, midY(rearSill), rearZ], [sideX, halfY(rearSill), 0], 2, 1),
  skyWindow([0, header, midZ], [sideX, 0, halfZ], 1, 1, true),
];

export const SKY_FALLOFF = {
  /** How far a window's sample point slides from its centre towards the surface. */
  slide: 0.2,
  /** Up-facing surfaces against the windshield: too close for one sample point. */
  nearDepth: 0.3,
  nearLo: 1.02,
  nearHi: 1.14,
  nearRoofed: 0.55,
  /** The same for the door tops, under the side glass. */
  ledgeDepth: 0.08,
  ledgeLo: 0.94,
  ledgeOpen: 0.85,
  /** Seats, console and dash roll stand between the glass and the floor. */
  wellFloor: 0.45,
  wellTop: 1.1,
  wellLevel: 0.15,
  /** Form factor → light level: the dash roll under the windshield keeps the full sky. */
  gain: 2.4,
  /** Skylight that has already bounced round the cabin: reaches faces no window sees. */
  bounce: 0.25,
  /**
   * The same at night. `NIGHT_IBL_LEVEL` is a readability floor rather than a sky, so it
   * is spread more evenly: with the day value the doors sank to black (#171).
   */
  bounceNight: 0.7,
  /** The console's trench: seats on both sides, open only towards the dash. */
  trenchHalf: 0.16,
  trenchFront: -0.15,
  trenchTop: 0.8,
  trenchLevel: 0.5,
  /** Half width of the step between inside and outside the glass. */
  soft: 0.02,
} as const;

function smoothstep(lo: number, hi: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
}

/** Share (0-1) of the sky's light on a surface at `p` facing `n` that comes in past the car body. */
export function skyFormFactor(p: Vec3, n: Vec3, roof: number): number {
  const f = SKY_FALLOFF;
  let sum = 0;
  for (const w of SKY_WINDOWS) {
    const d = [0, 0, 0];
    for (let i = 0; i < 3; i++) {
      const c = w.centre[i]!;
      const h = w.half[i]!;
      const nearest = Math.max(c - h, Math.min(c + h, p[i]!));
      d[i] = c + (nearest - c) * f.slide - p[i]!;
    }
    const r2 = d[0]! ** 2 + d[1]! ** 2 + d[2]! ** 2 + 1e-4;
    const facing = Math.max(0, d[0]! * n[0] + d[1]! * n[1] + d[2]! * n[2]);
    const through = Math.max(0, d[w.axis]! * w.out);
    sum += (w.roof ? 1 - roof : 1) * ((w.area * facing * through) / (r2 * (Math.PI * r2 + w.area)));
  }
  const near =
    smoothstep(f.nearDepth, 0, Math.abs(p[2] - frontZ)) *
    smoothstep(f.nearLo, f.nearHi, p[1]) *
    (0.5 + 0.5 * n[1]) *
    (1 + (f.nearRoofed - 1) * roof);
  const ledge =
    smoothstep(f.ledgeDepth, 0, sideX - Math.abs(p[0])) *
    smoothstep(f.ledgeLo, sideSill - f.soft, p[1]) *
    Math.max(0, n[1]) *
    f.ledgeOpen *
    (1 + (f.nearRoofed - 1) * roof);
  return Math.min(1, Math.max(sum, near, ledge));
}

/** 1 = outside the glass, in the open: side mirrors, wipers, the caps of the door tops. */
export function outsideGlass(p: Vec3): number {
  const s = SKY_FALLOFF.soft;
  const past = Math.max(
    smoothstep(sideX, sideX + 2 * s, Math.abs(p[0])),
    smoothstep(-frontZ, -frontZ + 2 * s, -p[2]),
  );
  return past * smoothstep(sideSill - 2 * s, sideSill, p[1]);
}

/** 1 = down between the front seats. */
function inTrench(p: Vec3): number {
  const f = SKY_FALLOFF;
  return (
    (1 - smoothstep(f.trenchHalf, f.trenchHalf + 0.06, Math.abs(p[0]))) *
    smoothstep(f.trenchFront, f.trenchFront + 0.25, p[2]) *
    (1 - smoothstep(f.trenchTop, f.trenchTop + 0.3, p[1]))
  );
}

/**
 * Level (0-1) of the pano IBL and sky fill at a surface. `roof` is `roofShade`,
 * `night` the rig's effective night. Scales indirect light only: the sun, the lamps and emitters are not touched.
 */
export function skyReachesCabin(p: Vec3, n: Vec3, roof: number, night = 0): number {
  const f = SKY_FALLOFF;
  const bounce = f.bounce + (f.bounceNight - f.bounce) * night;
  const trench = 1 + (f.trenchLevel - 1) * inTrench(p);
  const well = f.wellLevel + (1 - f.wellLevel) * smoothstep(f.wellFloor, f.wellTop, p[1]);
  const direct = Math.min(1, skyFormFactor(p, n, roof) * f.gain);
  const inside = (bounce + (1 - bounce) * direct) * well * trench;
  return inside + (1 - inside) * outsideGlass(p);
}
