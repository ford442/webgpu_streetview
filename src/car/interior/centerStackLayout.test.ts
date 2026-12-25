// @vitest-environment jsdom
/**
 * The dash screens are the cabin's brightest emitters, so anything that covers
 * one is the first thing the driver sees. Two checks: the layout table has no
 * overlaps, and in the built cabin every screen is what the driver's eye
 * reaches first, for every vehicle.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { VEHICLE_LIST, VEHICLES, type VehicleConfig } from '../VehicleManager';
import { SportDashboard } from '../variants/ConvertibleMode';
import { resolveGaugeLayout } from '../vehicleLayout';
import { FrustumCuller, GPU_PROFILES } from './performance';
import { CarInteriorDashboardBuilder, DASH, dashClusterNotch } from './CarInteriorDashboardBuilder';
import type { CarInteriorMaterials } from './CarInteriorMaterials';
import { CarInteriorVariantBuilder } from './CarInteriorVariantBuilder';
import { CenterDisplay } from './CenterDisplay';
import { DigitalClock } from './DigitalClock';
import { GeometryFactory } from './GeometryFactory';
import { LocationPanel } from './LocationPanel';
import { LODManager } from './LODManager';
import { createMaterials } from './MaterialFactory';
import { BUTTON_BACKLIGHT, cabinGlowScale, gaugeDialGlow } from './cabinLightingRamps';
import {
    BUTTON_BANK,
    CENTER_DISPLAY,
    CENTER_DISPLAY_BORDER,
    CLIMATE_KNOBS,
    CONVERTIBLE_POD,
    CORTIANICS_STRIP,
    DASH_CLOCK,
    DASH_VENTS,
    HAZARD_BUTTON,
    LOCATION_PANEL,
    LOCATION_PANEL_BORDER,
    START_BUTTON,
    VENT_BORDER,
    type DashRect,
} from './centerStackLayout';

/** jsdom has no 2D canvas; the screens only need a context that accepts paint calls. */
function stub2d(): void {
    const ctx = new Proxy({} as Record<string | symbol, unknown>, {
        get(target, prop) {
            if (prop === 'createRadialGradient' || prop === 'createLinearGradient') {
                return () => ({ addColorStop: () => undefined });
            }
            if (prop === 'measureText') return () => ({ width: 40 });
            if (prop === 'createImageData') {
                return (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) });
            }
            return prop in target ? target[prop] : () => undefined;
        },
        set(target, prop, value) {
            target[prop] = value;
            return true;
        },
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext' as never).mockReturnValue(ctx as never);
}

const grow = (r: DashRect, b: number): DashRect => ({ ...r, w: r.w + b * 2, h: r.h + b * 2 });
const disc = (c: { x: number; y: number; r: number }): DashRect => ({ x: c.x, y: c.y, w: c.r * 2, h: c.r * 2 });
const edges = (r: DashRect) => ({
    left: r.x - r.w / 2,
    right: r.x + r.w / 2,
    bottom: r.y - r.h / 2,
    top: r.y + r.h / 2,
});
/** Overlap depth in metres (≤ 0 = apart). */
const overlap = (a: DashRect, b: DashRect): number =>
    Math.min(
        (a.w + b.w) / 2 - Math.abs(a.x - b.x),
        (a.h + b.h) / 2 - Math.abs(a.y - b.y),
    );

const knobSpan = (CLIMATE_KNOBS.count - 1) * CLIMATE_KNOBS.pitch;
const PARTS: Record<string, DashRect> = {
    display: grow(CENTER_DISPLAY, CENTER_DISPLAY_BORDER),
    location: grow(LOCATION_PANEL, LOCATION_PANEL_BORDER),
    clock: DASH_CLOCK,
    ventLeft: grow(DASH_VENTS[0]!, VENT_BORDER),
    ventRight: grow(DASH_VENTS[1]!, VENT_BORDER),
    ventCentre: grow(DASH_VENTS[2]!, VENT_BORDER),
    hazard: disc(HAZARD_BUTTON),
    start: disc(START_BUTTON),
    knobs: {
        x: CLIMATE_KNOBS.x0 + knobSpan / 2,
        y: CLIMATE_KNOBS.y,
        w: knobSpan + CLIMATE_KNOBS.r * 2,
        h: CLIMATE_KNOBS.r * 2,
    },
    buttons: {
        x: BUTTON_BANK.x0 + ((BUTTON_BANK.cols - 1) * BUTTON_BANK.pitchX) / 2,
        y: BUTTON_BANK.y0 - ((BUTTON_BANK.rows - 1) * BUTTON_BANK.pitchY) / 2,
        w: (BUTTON_BANK.cols - 1) * BUTTON_BANK.pitchX + BUTTON_BANK.w,
        h: (BUTTON_BANK.rows - 1) * BUTTON_BANK.pitchY + BUTTON_BANK.h,
    },
};

describe('centre stack layout', () => {
    const names = Object.keys(PARTS);
    const pairs = names.flatMap((a, i) => names.slice(i + 1).map((b) => [a, b] as const));

    it.each(pairs)('%s and %s do not overlap', (a, b) => {
        expect(overlap(PARTS[a]!, PARTS[b]!)).toBeLessThanOrEqual(1e-9);
    });

    it.each(names)('%s sits on the dash face', (name) => {
        const e = edges(PARTS[name]!);
        expect(e.left).toBeGreaterThan(-DASH.halfW);
        expect(e.right).toBeLessThan(DASH.halfW);
        expect(e.bottom).toBeGreaterThanOrEqual(DASH.bottom);
        expect(e.top).toBeLessThanOrEqual(DASH.top + 1e-9);
    });

    it('stays clear of every vehicle\'s cluster opening', () => {
        for (const v of VEHICLE_LIST) {
            const n = dashClusterNotch(resolveGaugeLayout(v));
            const notch: DashRect = {
                x: (n.x0 + n.x1) / 2,
                y: (DASH.bottom + n.top) / 2,
                w: n.x1 - n.x0,
                h: n.top - DASH.bottom,
            };
            for (const name of names) expect(overlap(PARTS[name]!, notch), `${v.type} ${name}`).toBeLessThanOrEqual(1e-9);
        }
    });

    it('variant parts stay clear of the screens', () => {
        for (const part of [CONVERTIBLE_POD, CORTIANICS_STRIP]) {
            for (const name of ['display', 'location', 'clock']) {
                expect(overlap(PARTS[name]!, part)).toBeLessThanOrEqual(1e-9);
            }
        }
    });

    it('button caps have a gap between them, or the bank glows as one slab', () => {
        const bevel = 0.0015 * 2;
        expect(BUTTON_BANK.pitchX - BUTTON_BANK.w - bevel).toBeGreaterThan(0.004);
        expect(BUTTON_BANK.pitchY - BUTTON_BANK.h - bevel).toBeGreaterThan(0.004);
    });

    it('button backlight stays far under the dials at night', () => {
        const night = { effectiveNight: 1, headlightsOn: true, rpmFrac: 0, breathe: 0 };
        expect(BUTTON_BACKLIGHT * cabinGlowScale(1, true, 0)).toBeLessThan(gaugeDialGlow(night) * 0.2);
    });
});

describe('dash screens from the driver\'s seat', () => {
    beforeEach(stub2d);
    afterEach(() => vi.restoreAllMocks());

    /** Dash, screens and per-vehicle extras. No steering wheel: the driver looks around it. */
    function buildDash(config: VehicleConfig) {
        const cabin = new THREE.Group();
        const profile = GPU_PROFILES.medium;
        const materials = createMaterials(config, profile) as unknown as CarInteriorMaterials;
        const dash = new CarInteriorDashboardBuilder(
            cabin, materials, config, 'medium', new GeometryFactory(), new LODManager(new FrustumCuller()),
        ).build();
        const variant = new CarInteriorVariantBuilder(cabin, materials, config, 'medium').build();
        if (config.type === 'convertible') new SportDashboard(cabin).attachToCabin();
        const display = new CenterDisplay(config, 'medium');
        const location = new LocationPanel(config.accentColor, 'medium');
        cabin.add(display.group, location.mesh);
        const screens: Array<[string, THREE.Object3D, DashRect]> = [
            ['display', display.group, { ...CENTER_DISPLAY, w: 0.27, h: 0.17 }],
            ['location', location.mesh, LOCATION_PANEL],
        ];
        if (config.hasGauges) {
            const clock = new DigitalClock(config.accentColor, 'medium');
            cabin.add(clock.mesh);
            screens.push(['clock', clock.mesh, DASH_CLOCK]);
        }
        // Additive halos add light; they do not cover anything.
        for (const s of [...dash.glowSprites, ...variant.glowSprites]) s.mesh.visible = false;
        cabin.updateMatrixWorld(true);
        return { cabin, screens };
    }

    it.each(VEHICLE_LIST.map((v) => [v.type, v] as const))('%s: nothing covers a screen', (_type, config) => {
        const { cabin, screens } = buildDash(config);
        const eye = new THREE.Vector3(
            config.cameraPosition.x,
            config.cameraPosition.y,
            config.cameraPosition.z + config.defaultSeatOffset,
        );
        const solids: THREE.Object3D[] = [];
        cabin.traverseVisible((o) => { if (o instanceof THREE.Mesh) solids.push(o); });

        for (const [name, screen, rect] of screens) {
            const z = screen.getWorldPosition(new THREE.Vector3()).z;
            const own = new Set<THREE.Object3D>();
            screen.traverse((o) => own.add(o));
            for (const u of [-0.47, 0, 0.47]) {
                for (const v of [-0.47, 0, 0.47]) {
                    const target = new THREE.Vector3(rect.x + u * rect.w, rect.y + v * rect.h, z);
                    const ray = new THREE.Raycaster(eye, target.sub(eye).normalize());
                    const hit = ray.intersectObjects(solids, false)[0]?.object;
                    expect(hit && own.has(hit), `${name} (${u}, ${v}) hidden by ${hit?.name || hit?.type}`).toBe(true);
                }
            }
        }
    });

    it('the location panel is opaque', () => {
        const mat = new LocationPanel(VEHICLES.sedan.accentColor, 'medium').getMaterial();
        expect(mat.transparent).toBe(false);
        expect(mat.opacity).toBe(1);
    });

    it('the infotainment glass adds reflections, not a grey veil', () => {
        const { group, screenMesh } = new CenterDisplay(VEHICLES.sedan, 'medium');
        const glass = group.children.find(
            (o) => o !== screenMesh && o instanceof THREE.Mesh && (o.material as THREE.Material).transparent,
        ) as THREE.Mesh;
        expect((glass.material as THREE.MeshPhysicalMaterial).color.getHex()).toBe(0);
    });
});
