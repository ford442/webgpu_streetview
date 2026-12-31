import { describe, it, expect } from 'vitest';
import { SUN_APERTURE } from './sunAperture';
import { outsideGlass, skyFormFactor, skyReachesCabin } from './skyAperture';

type Vec3 = [number, number, number];

const UP: Vec3 = [0, 1, 0];
const POINTS: Record<string, [Vec3, Vec3]> = {
    floor: [[-0.35, 0.36, 0.1], UP],
    doorLow: [[-0.95, 0.5, 0], [1, 0, 0]],
    doorHigh: [[-0.95, 0.97, -0.2], [1, 0, 0]],
    dashLow: [[0.3, 0.65, -0.74], [0, 0, 1]],
    dashHigh: [[0.3, 0.97, -0.74], [0, 0, 1]],
    dashRoll: [[0, 1.15, -0.85], UP],
    cushion: [[0.45, 0.56, 0.1], UP],
    seatBack: [[0.45, 1, 0.43], [0, 0.148, -0.989]],
    console: [[0, 0.73, 0.3], UP],
    doorTop: [[0.95, 1.02, -0.2], UP],
};

/** Cosine-weighted rays from `p`: the share that leaves through a window. */
function countRays(p: Vec3, n: Vec3, roofed: boolean): number {
    const a = SUN_APERTURE;
    const side: Vec3 = Math.abs(n[1]) < 0.9 ? UP : [1, 0, 0];
    const cross = (u: Vec3, v: Vec3): Vec3 => [
        u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0],
    ];
    const raw = cross(side, n);
    const len = Math.hypot(...raw);
    const t = raw.map((v) => v / len) as Vec3;
    const b = cross(n, t);
    const steps = 96;
    let out = 0;
    for (let i = 0; i < steps; i++) {
        for (let j = 0; j < steps; j++) {
            const u = (i + 0.5) / steps;
            const phi = ((j + 0.5) / steps) * 2 * Math.PI;
            const r = Math.sqrt(u);
            const d = [0, 1, 2].map(
                (k) => t[k]! * r * Math.cos(phi) + b[k]! * r * Math.sin(phi) + n[k]! * Math.sqrt(1 - u),
            ) as Vec3;
            const tx = (Math.sign(d[0]) * a.sideX - p[0]) / d[0];
            const tz = ((d[2] < 0 ? a.frontZ : a.rearZ) - p[2]) / d[2];
            const y = p[1] + d[1] * Math.min(tx, tz);
            const sill = tx < tz ? a.sideSill : d[2] < 0 ? a.frontSill : a.rearSill;
            if (y > sill && (y < a.header || !roofed)) out++;
        }
    }
    return out / steps ** 2;
}

const level = (name: string, roof = 1, night = 0) => skyReachesCabin(...POINTS[name]!, roof, night);

describe('skyFormFactor', () => {
    it('agrees with counting rays out of the windows of a roofed car', () => {
        for (const [name, [p, n]] of Object.entries(POINTS)) {
            expect(Math.abs(skyFormFactor(p, n, 1) - countRays(p, n, true)), name).toBeLessThan(0.07);
        }
    });

    it('and out of an open one', () => {
        for (const [name, [p, n]] of Object.entries(POINTS)) {
            expect(Math.abs(skyFormFactor(p, n, 0) - countRays(p, n, false)), name).toBeLessThan(0.1);
        }
    });
});

describe('skyReachesCabin', () => {
    it('falls off from the glass down', () => {
        expect(level('dashRoll')).toBeGreaterThan(0.95);
        expect(level('dashHigh')).toBeLessThan(level('dashRoll'));
        expect(level('dashLow')).toBeLessThan(level('dashHigh') * 0.75);
        expect(level('doorLow')).toBeLessThan(level('doorHigh') * 0.6);
        expect(level('doorTop')).toBeGreaterThan(0.85);
        expect(level('floor')).toBeLessThan(level('cushion'));
        expect(level('floor')).toBeLessThan(level('console'));
    });

    it('never goes to black, and never above the open sky', () => {
        for (const roof of [0, 0.5, 1]) {
            for (const [p, n] of Object.values(POINTS)) {
                expect(skyReachesCabin(p, n, roof)).toBeGreaterThan(0.03);
                expect(skyReachesCabin(p, n, roof)).toBeLessThanOrEqual(1);
            }
        }
    });

    it('the night floor is spread more evenly, but keeps its order', () => {
        for (const name of Object.keys(POINTS)) {
            expect(level(name, 1, 1), name).toBeGreaterThanOrEqual(level(name, 1, 0));
        }
        expect(level('doorHigh', 1, 1)).toBeGreaterThan(0.5);
        expect(level('doorLow', 1, 1)).toBeLessThan(level('doorHigh', 1, 1));
        expect(level('floor', 1, 1)).toBeLessThan(0.2);
    });

    it('an open roof lets more in everywhere', () => {
        for (const name of ['floor', 'doorLow', 'dashLow', 'cushion', 'console', 'seatBack']) {
            expect(level(name, 0), name).toBeGreaterThan(level(name, 1));
        }
    });

    it('leaves what is outside the glass alone', () => {
        expect(outsideGlass([1.02, 1.1, -0.5])).toBe(1);
        expect(outsideGlass([-1.02, 1.1, -0.5])).toBe(1);
        expect(outsideGlass([0.2, 1.25, -0.93])).toBe(1);
        // The door card and the dash block reach past those planes below the glass.
        expect(outsideGlass([0.99, 0.7, 0])).toBe(0);
        expect(outsideGlass([0.3, 0.8, -1])).toBe(0);
    });
});
