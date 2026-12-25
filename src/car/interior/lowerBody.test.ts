// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { VEHICLE_LIST } from '../VehicleManager';
import { CarInteriorDashboardBuilder } from './CarInteriorDashboardBuilder';
import { CarInteriorDoorBuilder } from './CarInteriorDoorBuilder';
import { CarInteriorGlazingBuilder } from './CarInteriorGlazingBuilder';
import type { CarInteriorMaterials } from './CarInteriorMaterials';
import { CarInteriorShellBuilder } from './CarInteriorShellBuilder';
import { GeometryFactory } from './GeometryFactory';
import { LODManager } from './LODManager';
import { FrustumCuller } from './performance';

const materials = (): CarInteriorMaterials => {
    const mat = () => new THREE.MeshStandardMaterial({ side: THREE.DoubleSide });
    return {
        dashboard: mat(), leather: mat(), frame: mat(), metal: mat(),
        glass: mat(), mirror: mat(), accent: mat(), chrome: new THREE.MeshPhysicalMaterial(),
    };
};

/** The body around the driver at Low quality: no detail part may be what closes a gap. */
function buildBody(config: (typeof VEHICLE_LIST)[number]): THREE.Group {
    const group = new THREE.Group();
    const mats = materials();
    const geometry = new GeometryFactory();
    const lod = new LODManager(new FrustumCuller());
    if (config.hasDashboard) {
        new CarInteriorDashboardBuilder(group, mats, config, 'low', geometry, lod, true).build();
    }
    new CarInteriorDoorBuilder(group, mats, 'low', geometry, lod).build();
    new CarInteriorShellBuilder(group, new THREE.Group(), config, 'low', true).buildCabin();
    new CarInteriorGlazingBuilder(group, mats, 'low').build();
    group.updateMatrixWorld(true);
    return group;
}

/** Points on a box just outside the body, from the floor to below the window line. */
function* outsidePoints(): Generator<THREE.Vector3> {
    for (let y = 0.3; y <= 0.94; y += 0.04) {
        for (let x = -1.08; x <= 1.08; x += 0.04) yield new THREE.Vector3(x, y, -1.3);
        for (let z = -1.3; z <= 0.7; z += 0.04) {
            yield new THREE.Vector3(-1.08, y, z);
            yield new THREE.Vector3(1.08, y, z);
        }
    }
}

describe('lower body', () => {
    beforeEach(() => {
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext' as never).mockReturnValue(null as never);
    });
    afterEach(() => vi.restoreAllMocks());

    it.each(VEHICLE_LIST.map((v) => [v.type, v] as const))('%s: no road shows below the windows', (_type, config) => {
        const body = buildBody(config);
        const eye = new THREE.Vector3(
            config.cameraPosition.x,
            config.cameraPosition.y,
            config.cameraPosition.z + config.defaultSeatOffset,
        );
        const ray = new THREE.Raycaster();
        const leaks: string[] = [];
        for (const point of outsidePoints()) {
            const toPoint = point.clone().sub(eye);
            ray.set(eye, toPoint.clone().normalize());
            ray.far = toPoint.length();
            const opaque = ray.intersectObject(body, true)
                .some((hit) => !((hit.object as THREE.Mesh).material as THREE.Material).transparent);
            if (!opaque) leaks.push(point.toArray().map((v) => v.toFixed(2)).join(','));
        }
        expect(leaks).toEqual([]);
    });
});
