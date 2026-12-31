import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as THREE from 'three';
import { VEHICLES } from '../VehicleManager';
import { resolveSteeringWheel } from '../vehicleLayout';
import type { CabinRenderer } from './createCabinRenderer';
import type { CabinEnvTarget } from './cabinPmrem';

/**
 * The studio-cube IBL is a fallback that `PanoEnvironment` is documented to
 * take ownership of on the first pano hop. On WebGPU the fallback install is
 * asynchronous (the generator has to wait for `renderer.init()`), so it can now
 * finish *after* the real pano environment has landed. These pin that it never
 * stomps the winner, and never leaks the target it built.
 */

let resolveScene: ((target: CabinEnvTarget) => void) | null = null;
let rejectScene: ((err: Error) => void) | null = null;
const generatorDispose = vi.fn();

vi.mock('./cabinPmrem', () => ({
    createCabinPmrem: vi.fn(() => ({
        fromSceneAsync: () =>
            new Promise<CabinEnvTarget>((resolve, reject) => {
                resolveScene = resolve;
                rejectScene = reject;
            }),
        fromEquirectangular: vi.fn(),
        dispose: generatorDispose,
    })),
}));

import { DASH_SPILL_COLOR } from './cabinLightingRamps';
import { DASH } from './CarInteriorDashboardBuilder';
import { buildInteriorLighting } from './LightingBuilder';
import { steeringAxis } from './CarInteriorSteeringBuilder';
import { createCabinPmrem } from './cabinPmrem';
import { resetCabinMaterialBackendForTests, setCabinMaterialBackend } from './cabinMaterialBackend';
import { setCabinTslApi } from './cabinTslRegistry';
import type { CabinTslApi } from './cabinTslMaterials';

const RENDERER = { isWebGLRenderer: true } as unknown as CabinRenderer;

function studioTarget(): CabinEnvTarget {
    return { texture: new THREE.Texture(), dispose: vi.fn() };
}

/** Let the awaited fallback continue past its `await`. */
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('LightingBuilder — studio IBL ownership', () => {
    beforeEach(() => {
        resolveScene = null;
        rejectScene = null;
        generatorDispose.mockClear();
        vi.mocked(createCabinPmrem).mockClear();
    });

    it('installs the studio environment when nothing else claimed it', async () => {
        const scene = new THREE.Scene();
        buildInteriorLighting(scene, new THREE.Group(), RENDERER, VEHICLES.sedan);

        const target = studioTarget();
        resolveScene!(target);
        await flush();

        expect(scene.environment).toBe(target.texture);
        expect(target.dispose).not.toHaveBeenCalled();
        expect(generatorDispose).toHaveBeenCalledTimes(1);
    });

    it('does not stomp a pano environment that landed while it was awaiting', async () => {
        const scene = new THREE.Scene();
        buildInteriorLighting(scene, new THREE.Group(), RENDERER, VEHICLES.sedan);

        // PanoEnvironment wins the race.
        const panoEnv = new THREE.Texture();
        scene.environment = panoEnv;

        const target = studioTarget();
        resolveScene!(target);
        await flush();

        expect(scene.environment).toBe(panoEnv);
        // The studio target it built is dropped rather than leaked.
        expect(target.dispose).toHaveBeenCalledTimes(1);
        expect(generatorDispose).toHaveBeenCalledTimes(1);
    });

    it('leaves the cabin on analytic lights if the generator fails', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const scene = new THREE.Scene();
        const lights = buildInteriorLighting(scene, new THREE.Group(), RENDERER, VEHICLES.sedan);

        rejectScene!(new Error('no backend'));
        await flush();

        expect(scene.environment).toBeNull();
        expect(lights.hemisphereLight).toBeInstanceOf(THREE.HemisphereLight);
        // Still disposed on the failure path.
        expect(generatorDispose).toHaveBeenCalledTimes(1);
    });

    it('dome is a downward cone in car-body space that misses the windshield', () => {
        const group = new THREE.Group();
        const dome = buildInteriorLighting(new THREE.Scene(), group, RENDERER, VEHICLES.sedan).domeLightSource;

        // Light and target both ride the car rig, so the cone never follows the head.
        expect(dome.parent).toBe(group);
        expect(dome.target.parent).toBe(group);
        const axis = dome.target.position.clone().sub(dome.position).normalize();
        expect(axis.y).toBeCloseTo(-1, 5);

        // three's spot falloff: smoothstep(cos(angle), cos(angle·(1 − penumbra)), cos θ).
        const falloff = (x: number, y: number, z: number) => {
            const cosTheta = new THREE.Vector3(x, y, z).sub(dome.position).normalize().dot(axis);
            return THREE.MathUtils.smoothstep(
                cosTheta,
                Math.cos(dome.angle),
                Math.cos(dome.angle * (1 - dome.penumbra)),
            );
        };
        // Windshield centre (CarInteriorGlazingBuilder): at the rim of the
        // cone, where the penumbra has taken the light to nothing — the dome
        // cannot veil the road through the glass.
        expect(falloff(0, 1.3, -0.88)).toBeLessThan(0.01);
        // Steering wheel centre and the driver's seat are well inside it.
        expect(falloff(-0.35, 0.86, -0.52)).toBeGreaterThan(0.35);
        expect(falloff(-0.35, 0.6, 0.2)).toBeGreaterThan(0.8);
        expect(dome.penumbra).toBe(1);
    });

    it('builds the analytic rig synchronously, before the IBL resolves', () => {
        const scene = new THREE.Scene();
        const lights = buildInteriorLighting(scene, new THREE.Group(), RENDERER, VEHICLES.sedan);

        expect(lights.sunLight).toBeInstanceOf(THREE.DirectionalLight);
        expect(lights.domeLightSource).toBeInstanceOf(THREE.SpotLight);
        expect(scene.environment).toBeNull();
        // Accent stays on emissive trim. The dash point is a warm spill for
        // every vehicle, including the green sedan.
        expect(lights.dashLight.color.getHex()).toBe(DASH_SPILL_COLOR);
        expect(lights.dashLight.color.getHex()).not.toBe(
            parseInt(VEHICLES.sedan.accentColor.replace('#', ''), 16),
        );
    });

    it('keeps the dash spill and bounce lights clear of the dash block', () => {
        // Decay-2 point lights inverse-square any surface they sit next to into
        // a hot ring. The bounce used to sit 5 cm off the lower dash face.
        const lights = buildInteriorLighting(new THREE.Scene(), new THREE.Group(), RENDERER, VEHICLES.sedan);
        const dashBlock = new THREE.Box3(
            new THREE.Vector3(-DASH.halfW, DASH.bottom, DASH.face - DASH.depth),
            new THREE.Vector3(DASH.halfW, DASH.top, DASH.face),
        );
        for (const light of [lights.dashLight, lights.interiorBounceLight]) {
            expect(dashBlock.distanceToPoint(light.position)).toBeGreaterThanOrEqual(0.4);
        }
    });

    it.each(Object.entries(VEHICLES).filter(([, c]) => c.hasSteeringWheel))(
        '%s: the dash spill does not light the steering wheel harder than the dash',
        (_type, config) => {
            // The wheel stands between the driver and the cluster. When the spill sat
            // ~10 cm off the lower rim, the rim was the brightest thing in the night cabin.
            const { dashLight } = buildInteriorLighting(new THREE.Scene(), new THREE.Group(), RENDERER, config);
            const wheel = resolveSteeringWheel(config);
            const axis = steeringAxis(wheel.tilt);
            // Rim centreline: a circle about the column axis, spanned by x and the in-plane "up".
            const centre = new THREE.Vector3(wheel.position.x, wheel.position.y, wheel.position.z);
            const right = new THREE.Vector3(1, 0, 0);
            const up = new THREE.Vector3(0, axis.z, -axis.y);
            let nearest = Infinity;
            for (let i = 0; i < 72; i++) {
                const a = (i / 72) * Math.PI * 2;
                const p = centre.clone()
                    .addScaledVector(right, Math.cos(a) * wheel.rimRadius)
                    .addScaledVector(up, Math.sin(a) * wheel.rimRadius);
                nearest = Math.min(nearest, p.distanceTo(dashLight.position));
            }
            const toDash = Math.abs(DASH.face - dashLight.position.z);
            expect(nearest).toBeGreaterThanOrEqual(0.25);
            // Inverse-square: the nearest rim point takes at most ~3x the dash face's light.
            expect((toDash / nearest) ** 2).toBeLessThan(3);
        },
    );
});

describe('LightingBuilder — the sun and the sky come in through the glass', () => {
    const node = { isNode: true };
    const skyNode = { isNode: true };
    const createSunThroughGlassNode = vi.fn(() => node);
    const createSkyThroughGlassNode = vi.fn(() => skyNode);

    beforeEach(() => {
        createSunThroughGlassNode.mockClear();
        createSkyThroughGlassNode.mockClear();
        setCabinTslApi({ createSunThroughGlassNode, createSkyThroughGlassNode } as unknown as CabinTslApi);
    });
    afterEach(() => {
        setCabinTslApi(undefined);
        resetCabinMaterialBackendForTests();
    });

    const sunNode = () => {
        const roofShade = () => 1;
        const effectiveNight = () => 0.5;
        const { sunLight, hemisphereLight } = buildInteriorLighting(
            new THREE.Scene(), new THREE.Group(), RENDERER, VEHICLES.sedan, { roofShade, effectiveNight },
        );
        return {
            sunLight, hemisphereLight, roofShade, effectiveNight,
            colorNode: (sunLight as { colorNode?: unknown }).colorNode,
            skyColorNode: (hemisphereLight as { colorNode?: unknown }).colorNode,
        };
    };

    it('shades the sun with the car body on the WebGPU cabin, without a shadow map', () => {
        setCabinMaterialBackend('webgpu');
        const { sunLight, roofShade, colorNode } = sunNode();
        expect(createSunThroughGlassNode).toHaveBeenCalledWith(sunLight, roofShade);
        expect(colorNode).toBe(node);
        expect(sunLight.castShadow).toBe(false);
    });

    it('hangs the sky falloff on the hemisphere light, under the same roof', () => {
        setCabinMaterialBackend('webgpu');
        const { hemisphereLight, roofShade, effectiveNight, skyColorNode } = sunNode();
        expect(createSkyThroughGlassNode).toHaveBeenCalledWith(hemisphereLight, roofShade, effectiveNight);
        expect(skyColorNode).toBe(skyNode);
    });

    it('leaves the WebGL fallback on the plain light', () => {
        expect(sunNode().colorNode).toBeUndefined();
        expect(sunNode().skyColorNode).toBeUndefined();
        expect(createSunThroughGlassNode).not.toHaveBeenCalled();
        expect(createSkyThroughGlassNode).not.toHaveBeenCalled();
    });
});
