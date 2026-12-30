// @vitest-environment jsdom
/**
 * The dash screens are the cabin's brightest emitters, so anything that covers
 * one is the first thing the driver sees. Two checks: the layout table has no
 * overlaps, and in the built cabin every screen is what the driver's eye
 * reaches first, for every vehicle.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { VEHICLE_LIST, VEHICLES, vehicleGlowColor, type VehicleConfig } from '../VehicleManager';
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
import { beginCabinGlowRegistry, createMaterials, resetGlowRegistry, setCabinGlowState } from './MaterialFactory';
import { CLUSTER_RING_GLOW, LEGEND_GLOW, RED_BUTTON_GLOW, SCREEN_ROUGHNESS } from './cabinLightingRamps';
import {
    BUTTON_BANK,
    CENTER_DISPLAY,
    CENTER_DISPLAY_BORDER,
    CLIMATE_KNOBS,
    CONVERTIBLE_POD,
    CORTIANICS_STRIP,
    DASH_CLOCK,
    DASH_EDGE,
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

    it('control legends are lit like the gauge rings at most, red caps far less', () => {
        expect(LEGEND_GLOW).toBeLessThanOrEqual(CLUSTER_RING_GLOW * 1.3);
        expect(RED_BUTTON_GLOW).toBeLessThan(CLUSTER_RING_GLOW * 0.2);
    });
});

describe('dash controls', () => {
    beforeEach(stub2d);
    afterEach(() => {
        vi.restoreAllMocks();
        resetGlowRegistry();
    });

    function buildControls(lod = new LODManager(new FrustumCuller())) {
        const cabin = new THREE.Group();
        const config = VEHICLES.sedan;
        const materials = createMaterials(config, GPU_PROFILES.medium) as unknown as CarInteriorMaterials;
        beginCabinGlowRegistry(config, {});
        new CarInteriorDashboardBuilder(cabin, materials, config, 'medium', new GeometryFactory(), lod).build();
        cabin.updateMatrixWorld(true);
        return { cabin, lod };
    }
    const size = (o: THREE.Object3D) => new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3());

    it('knobs and round buttons face the driver and stand on the dash', () => {
        const { cabin, lod } = buildControls();
        for (const [name, r] of [['hazardBtn', HAZARD_BUTTON.r], ['startBtn', 0.018]] as const) {
            const button = cabin.getObjectByName(name)!;
            const s = size(button);
            // A disc seen face-on: full size across and up, shallow in depth.
            expect(s.x, name).toBeCloseTo(r * 2, 2);
            expect(s.y, name).toBeCloseTo(r * 2, 2);
            expect(s.z, name).toBeLessThan(r);
            expect(new THREE.Box3().setFromObject(button).min.z, name).toBeCloseTo(DASH.face, 3);
        }
        const knobs = lod.getBatch('knobs')!;
        const m = new THREE.Matrix4();
        for (let i = 0; i < CLIMATE_KNOBS.count; i++) {
            knobs.getMatrixAt(i, m);
            const box = knobs.geometry.clone().applyMatrix4(m);
            box.computeBoundingBox();
            const s = box.boundingBox!.getSize(new THREE.Vector3());
            expect(s.y).toBeCloseTo(s.x, 2);
            expect(s.z).toBeLessThan(s.x);
            expect(box.boundingBox!.min.z).toBeCloseTo(DASH.face, 3);
        }
    });

    it('light their markings, not the caps, and go out by day', () => {
        const { cabin } = buildControls();
        const caps: THREE.Mesh[] = [];
        cabin.traverse((o) => {
            if (!(o instanceof THREE.Mesh)) return;
            // Unlit paint on a control ignores the night.
            if (!o.name.startsWith('cabin')) expect(o.material, o.name).not.toBeInstanceOf(THREE.MeshBasicMaterial);
            if ((o.material as THREE.Material).name === 'dashButtonCap') caps.push(o);
        });
        expect(caps).toHaveLength(BUTTON_BANK.rows * BUTTON_BANK.cols);
        const mat = caps[0]!.material as THREE.MeshStandardMaterial;
        expect(mat.emissiveMap).toBeTruthy();
        expect(mat.emissiveMap).not.toBe(mat.map);
        setCabinGlowState(1, true, 0);
        const night = mat.emissiveIntensity;
        setCabinGlowState(0, true, 0);
        expect(mat.emissiveIntensity).toBeLessThan(night * 0.1);

        // Each cap shows its own cell of the legend sheet.
        const cells = caps.map((cap) => {
            const uv = cap.geometry.getAttribute('uv');
            let u = 0;
            let v = 0;
            for (let i = 0; i < uv.count; i++) {
                u += uv.getX(i) / uv.count;
                v += uv.getY(i) / uv.count;
            }
            return `${Math.floor(u * BUTTON_BANK.cols)},${Math.floor(v * BUTTON_BANK.rows)}`;
        });
        expect(new Set(cells).size).toBe(caps.length);
        // Row 0, column 0 is the top left of the bank and of the (flipped) sheet.
        expect(cells[0]).toBe('0,1');
    });

    it.each(VEHICLE_LIST.map((v) => [v.type, v] as const))('%s: gauge rings and their halo are one colour, the HUD\'s', (_type, config) => {
        const cabin = new THREE.Group();
        const materials = createMaterials(config, GPU_PROFILES.medium) as unknown as CarInteriorMaterials;
        const { glowSprites } = new CarInteriorDashboardBuilder(
            cabin, materials, config, 'medium', new GeometryFactory(), new LODManager(new FrustumCuller()),
        ).build();
        const glow = new THREE.Color(vehicleGlowColor(config)).getHex();
        const rings: THREE.MeshStandardMaterial[] = [];
        cabin.traverse((o) => {
            const mat = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
            if (mat?.name === 'gaugeRing') rings.push(mat);
        });
        expect(rings).toHaveLength(2);
        expect(glowSprites.map((g) => g.kind)).toEqual(
            config.type === 'cortianics' ? ['dial', 'dial'] : ['edge', 'dial', 'dial'],
        );
        for (const ring of rings) expect(ring.emissive.getHex()).toBe(glow);
        for (const halo of glowSprites) expect(halo.baseColor.getHex()).toBe(glow);
    });

    it('knob ticks still follow the night after a vehicle swap', () => {
        const { lod } = buildControls();
        // A swap resets the registry but keeps the instanced batches and their materials.
        buildControls(lod);
        const tick = lod.getBatch('indicators')!.material as THREE.MeshStandardMaterial;
        setCabinGlowState(1, false, 0);
        const night = tick.emissiveIntensity;
        setCabinGlowState(0, false, 0);
        expect(tick.emissiveIntensity).toBeLessThan(night * 0.1);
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

    it.each(VEHICLE_LIST.map((v) => [v.type, v] as const))('%s: the driver sees the dash light line', (type, config) => {
        const { cabin } = buildDash(config);
        const ownStrip = type === 'cortianics';
        const line = cabin.getObjectByName(ownStrip ? 'CortianicsAmbientStrip' : 'dashEdgeLight')!;
        const rect = ownStrip ? CORTIANICS_STRIP : { x: 0, ...DASH_EDGE };
        const front = new THREE.Box3().setFromObject(line).max.z;
        const eye = new THREE.Vector3(
            config.cameraPosition.x,
            config.cameraPosition.y,
            config.cameraPosition.z + config.defaultSeatOffset,
        );
        const solids: THREE.Object3D[] = [];
        cabin.traverseVisible((o) => { if (o instanceof THREE.Mesh) solids.push(o); });
        for (const u of [-0.48, -0.25, 0, 0.25, 0.48]) {
            const target = new THREE.Vector3(rect.x + u * rect.w, rect.y, front);
            const hit = new THREE.Raycaster(eye, target.sub(eye).normalize()).intersectObjects(solids, false)[0]?.object;
            expect(hit, `at ${u}: hidden by ${hit?.name || hit?.type}`).toBe(line);
        }
    });

    it('the convertible\'s painted stripe does not share the dash face\'s plane', () => {
        const { cabin } = buildDash(VEHICLES.convertible);
        const stripe = new THREE.Box3().setFromObject(cabin.getObjectByName('sportDashTrim')!);
        expect(stripe.max.z - DASH.face).toBeGreaterThan(0.001);
    });

    it('the location panel is opaque', () => {
        const mat = new LocationPanel(VEHICLES.sedan.accentColor, 'medium').getMaterial();
        expect(mat.transparent).toBe(false);
        expect(mat.opacity).toBe(1);
    });

    it('no dash screen is glossy enough to mirror the instrument spill', () => {
        const display = new CenterDisplay(VEHICLES.sedan, 'medium');
        display.group.traverse((o) => {
            if (o instanceof THREE.Mesh) expect((o.material as THREE.Material).transparent).toBe(false);
        });
        const screens = [
            display.getMaterial(),
            new LocationPanel(VEHICLES.sedan.accentColor, 'medium').getMaterial(),
            new DigitalClock(VEHICLES.sedan.accentColor, 'medium').getMaterial(),
        ];
        for (const mat of screens) expect(mat.roughness).toBe(SCREEN_ROUGHNESS);
    });

    it('the lab monitors show a picture each, with no halo over a blank face', () => {
        const cabin = new THREE.Group();
        const materials = createMaterials(VEHICLES['science-lab'], GPU_PROFILES.medium) as unknown as CarInteriorMaterials;
        const { glowSprites, auxDisplayMats } = new CarInteriorVariantBuilder(cabin, materials, VEHICLES['science-lab'], 'medium').build();
        expect(glowSprites).toHaveLength(0);
        expect(auxDisplayMats).toHaveLength(1);
        expect(auxDisplayMats[0]!.emissiveMap).toBe(auxDisplayMats[0]!.map);
        const spans: string[] = [];
        cabin.traverse((o) => {
            if (o.name !== 'labMonitorScreen') return;
            const uv = (o as THREE.Mesh).geometry.getAttribute('uv');
            spans.push(`${uv.getX(0)}-${uv.getX(1)}`);
        });
        expect(spans).toEqual(['0-0.5', '0.5-1']);
    });
});
