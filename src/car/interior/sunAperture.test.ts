import { describe, it, expect } from 'vitest';
import { ROOF_CLOSED_Y, ROOF_OPEN_Y } from '../../config/carSpatialModel';
import { roofShade, sunReachesCabin } from './sunAperture';

type Vec3 = [number, number, number];

/** Towards a sun at `bearing` degrees off the nose (+ = right) and `altitude` degrees up. */
function sunAt(bearing: number, altitude: number): Vec3 {
    const b = (bearing * Math.PI) / 180;
    const a = (altitude * Math.PI) / 180;
    return [Math.sin(b) * Math.cos(a), Math.sin(a), -Math.cos(b) * Math.cos(a)];
}

const FLOOR: Vec3 = [-0.35, 0.36, 0.1];
const DRIVER_CUSHION: Vec3 = [-0.35, 0.56, 0.2];
const PASSENGER_CUSHION: Vec3 = [0.45, 0.56, 0.2];
const DASH_ROLL: Vec3 = [0.1, 1.15, -0.85];
const CONSOLE: Vec3 = [0, 0.73, 0.3];

describe('sunReachesCabin', () => {
    it('a high sun does not shine through the roof', () => {
        for (const bearing of [0, 45, 90, 135, 180, 270]) {
            for (const p of [FLOOR, DRIVER_CUSHION, PASSENGER_CUSHION, CONSOLE]) {
                expect(sunReachesCabin(p, sunAt(bearing, 75), 1)).toBe(0);
            }
        }
    });

    it('the sun ahead lights the dash roll through the windshield', () => {
        expect(sunReachesCabin(DASH_ROLL, sunAt(10, 45), 1)).toBe(1);
        // And from behind the same sun is on the roof.
        expect(sunReachesCabin(DASH_ROLL, sunAt(190, 45), 1)).toBe(0);
    });

    it('a sun off one side lights the seat by that window, not the far one', () => {
        const right = sunAt(90, 50);
        expect(sunReachesCabin(PASSENGER_CUSHION, right, 1)).toBeGreaterThan(0.9);
        expect(sunReachesCabin(DRIVER_CUSHION, right, 1)).toBe(0);
    });

    it('the doors, the dash and the rear bulkhead stop a low sun below the windows', () => {
        for (const bearing of [0, 90, 180, 270]) {
            expect(sunReachesCabin(FLOOR, sunAt(bearing, 8), 1)).toBe(0);
        }
    });

    it('a corner pillar throws a shadow', () => {
        const p: Vec3 = [0.3, 1.2, -0.3];
        // Straight at the right A-pillar from here, then either side of it.
        const atPillar = (Math.atan2(0.96 - 0.3, 0.88 - 0.3) * 180) / Math.PI;
        expect(sunReachesCabin(p, sunAt(atPillar, 10), 1)).toBe(0);
        expect(sunReachesCabin(p, sunAt(atPillar - 12, 10), 1)).toBe(1);
        expect(sunReachesCabin(p, sunAt(atPillar + 12, 10), 1)).toBe(1);
    });

    it('an open car takes the sun from above, but its doors still shade the floor', () => {
        expect(sunReachesCabin(DRIVER_CUSHION, sunAt(0, 75), 0)).toBe(1);
        expect(sunReachesCabin(FLOOR, sunAt(90, 8), 0)).toBe(0);
    });

    it('leaves what is outside the glass in the sun', () => {
        // Side mirror, sun on its side of the car; wiper, sun ahead.
        expect(sunReachesCabin([1.02, 1.15, -0.5], sunAt(90, 45), 1)).toBe(1);
        expect(sunReachesCabin([0.2, 1.25, -0.9], sunAt(0, 45), 1)).toBe(1);
    });

    it('lights both mirror housings alike with the sun on the car\'s axis', () => {
        for (const [bearing, altitude] of [[0, 45], [180, 45], [0, 20], [2, 45], [-2, 45], [0, 90]] as const) {
            for (const y of [0.94 + 0.08, 1.05, 1.17]) {
                expect(sunReachesCabin([1.02, y, -0.5], sunAt(bearing, altitude), 1)).toBe(1);
                expect(sunReachesCabin([-1.02, y, -0.5], sunAt(bearing, altitude), 1)).toBe(1);
            }
        }
    });

    it('the roof still shades a mirror from a sun across the car', () => {
        expect(sunReachesCabin([1.02, 1.1, -0.5], sunAt(-90, 45), 1)).toBe(0);
        expect(sunReachesCabin([-1.02, 1.1, -0.5], sunAt(90, 45), 1)).toBe(0);
        // Low enough and it comes in one window and out of the other.
        expect(sunReachesCabin([1.02, 1.1, -0.5], sunAt(-90, 8), 1)).toBe(1);
    });

    it('is finite with the sun straight overhead', () => {
        expect(sunReachesCabin(CONSOLE, [0, 1, 0], 1)).toBe(0);
        expect(sunReachesCabin(CONSOLE, [0, 1, 0], 0)).toBe(1);
    });
});

describe('roofShade', () => {
    it('follows the roof down, and an open car has none', () => {
        expect(roofShade(ROOF_CLOSED_Y, true)).toBe(1);
        expect(roofShade(ROOF_OPEN_Y, true)).toBe(0);
        expect(roofShade(-0.15, true)).toBeCloseTo(0.5);
        expect(roofShade(ROOF_CLOSED_Y, false)).toBe(0);
    });
});
