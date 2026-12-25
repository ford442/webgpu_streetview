import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { VEHICLE_LIST } from '../VehicleManager';
import { resolveGaugeLayout, resolveSteeringWheel } from '../vehicleLayout';
import { CarInteriorGlazingBuilder } from './CarInteriorGlazingBuilder';
import type { CarInteriorMaterials } from './CarInteriorMaterials';
import { CarInteriorSteeringBuilder, SPOKE_ANGLES, steeringAxis } from './CarInteriorSteeringBuilder';

const materials = (): CarInteriorMaterials => {
    const named = (name: string) => Object.assign(new THREE.MeshStandardMaterial(), { name });
    return {
        dashboard: named('dashboard'),
        leather: named('leather'),
        frame: named('frame'),
        metal: named('metal'),
        glass: named('glass'),
        mirror: named('mirror'),
        accent: named('accent'),
        chrome: Object.assign(new THREE.MeshPhysicalMaterial(), { name: 'chrome' }),
    };
};

const wheeled = VEHICLE_LIST.filter((v) => v.hasSteeringWheel).map((v) => [v.type, v] as const);

/** Where the app seats the driver: camera anchor plus the default seat slider. */
const driverEye = (config: (typeof VEHICLE_LIST)[number]) =>
    new THREE.Vector3(
        config.cameraPosition.x,
        config.cameraPosition.y,
        config.cameraPosition.z + config.defaultSeatOffset,
    );

function build(config: (typeof VEHICLE_LIST)[number]) {
    const group = new THREE.Group();
    const result = new CarInteriorSteeringBuilder(group, materials(), config).build();
    group.updateMatrixWorld(true);
    return { group, ...result };
}

/** World-space direction of a mesh's local axis. */
const worldAxis = (obj: THREE.Object3D, local: THREE.Vector3) =>
    local.clone().transformDirection(obj.matrixWorld);

describe('steering wheel faces the driver', () => {
    it.each(wheeled)('%s: rim, horn pad and column share one axis', (_type, config) => {
        const { group, steeringWheelGroup } = build(config);
        const axis = steeringAxis(resolveSteeringWheel(config).tilt);
        const expected = new THREE.Vector3(0, axis.y, axis.z);

        // Torus axis is local Z, cylinder axis is local Y.
        const rim = steeringWheelGroup.getObjectByName('steeringWheelRim')!;
        const hub = steeringWheelGroup.getObjectByName('steeringWheelHub')!;
        const column = group.getObjectByName('steeringColumn')!;
        expect(worldAxis(rim, new THREE.Vector3(0, 0, 1)).angleTo(expected)).toBeLessThan(1e-6);
        expect(Math.abs(worldAxis(hub, new THREE.Vector3(0, 1, 0)).dot(expected))).toBeCloseTo(1, 6);
        expect(Math.abs(worldAxis(column, new THREE.Vector3(0, 1, 0)).dot(expected))).toBeCloseTo(1, 6);

        // The driver looks down the axis, not across the rim's edge.
        const toEye = driverEye(config).sub(steeringWheelGroup.position).normalize();
        expect(THREE.MathUtils.radToDeg(toEye.angleTo(expected))).toBeLessThan(10);
    });

    it.each(wheeled)('%s: steering turns the wheel in its own plane', (_type, config) => {
        const { steeringWheelGroup } = build(config);
        const rim = steeringWheelGroup.getObjectByName('steeringWheelRim')!;
        const before = worldAxis(rim, new THREE.Vector3(0, 0, 1));
        // What CarInteriorAnimator does with the steering angle.
        steeringWheelGroup.rotation.z = 1.1;
        steeringWheelGroup.updateMatrixWorld(true);
        expect(worldAxis(rim, new THREE.Vector3(0, 0, 1)).angleTo(before)).toBeLessThan(1e-6);
    });

    it.each(wheeled)('%s: the column runs from behind the horn pad into the dash', (_type, config) => {
        const { group, steeringWheelGroup } = build(config);
        const column = group.getObjectByName('steeringColumn') as THREE.Mesh;
        const len = (column.geometry as THREE.CylinderGeometry).parameters.height;
        const axis = steeringAxis(resolveSteeringWheel(config).tilt);
        const near = column.position.clone().add(new THREE.Vector3(0, axis.y, axis.z).multiplyScalar(len / 2));
        const far = column.position.clone().sub(new THREE.Vector3(0, axis.y, axis.z).multiplyScalar(len / 2));
        expect(near.distanceTo(steeringWheelGroup.position)).toBeLessThan(0.03);
        // DASH.face is z -0.75; the cluster face is the gauge layout's z.
        expect(far.z).toBeLessThan(-0.75);
        expect(far.z).toBeGreaterThan(resolveGaugeLayout(config).speed.z);
    });

    it('no spoke crosses the upper half of the rim', () => {
        for (const angle of SPOKE_ANGLES) expect(Math.sin(angle)).toBeLessThan(0);
    });

    it.each(wheeled.filter(([, v]) => v.hasGauges))(
        '%s: both dials show through the rim from the driver\'s seat',
        (_type, config) => {
            const { steeringWheelGroup } = build(config);
            const wheel = resolveSteeringWheel(config);
            const layout = resolveGaugeLayout(config);
            const eye = driverEye(config);
            const axis = steeringAxis(wheel.tilt);
            const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(
                new THREE.Vector3(0, axis.y, axis.z),
                steeringWheelGroup.position,
            );
            const hubRadius = wheel.rimRadius * 0.3;
            for (const dial of [layout.speed, layout.tacho]) {
                const centre = new THREE.Vector3(dial.x, dial.y, dial.z);
                const hit = new THREE.Vector3();
                new THREE.Ray(eye, centre.clone().sub(eye).normalize()).intersectPlane(plane, hit);
                const local = steeringWheelGroup.worldToLocal(hit.clone());
                const r = Math.hypot(local.x, local.y);
                // The needle pivot is seen above the horn pad and the spokes,
                // well inside the rim.
                expect(local.y).toBeGreaterThan(0.02);
                expect(r).toBeGreaterThan(hubRadius + 0.03);
                expect(r).toBeLessThan(wheel.rimRadius * 0.82);
            }
        },
    );

    it.each(wheeled)('%s: the rim top stays under the dash top', (_type, config) => {
        const { steeringWheelGroup } = build(config);
        const wheel = resolveSteeringWheel(config);
        const top = steeringWheelGroup.localToWorld(new THREE.Vector3(0, wheel.rimRadius * 1.1, 0));
        const eye = driverEye(config);
        const below = (p: THREE.Vector3) => Math.atan2(eye.y - p.y, eye.z - p.z);
        // Dash crown: half-cylinder of radius 0.15 on y 1.0 at z -0.85.
        expect(below(top)).toBeGreaterThan(below(new THREE.Vector3(0, 1.15, -0.85)) + 0.1);
    });
});

describe('the driver has a clear view of the cabin', () => {
    it.each(VEHICLE_LIST.map((v) => [v.type, v] as const))(
        '%s: the default seat position is in front of the headrest',
        (_type, config) => {
            // Headrest front face: centre z 0.5, 0.08 deep (CarInteriorSeatBuilder).
            expect(driverEye(config).z).toBeLessThan(0.46 - 0.05);
        },
    );

    it('the parcel shelf sits behind the seat backs, over a rear bulkhead', () => {
        const group = new THREE.Group();
        new CarInteriorGlazingBuilder(group, materials(), 'medium').build();
        const box = (name: string) => {
            const mesh = group.getObjectByName(name) as THREE.Mesh;
            expect(mesh, `${name} is built`).toBeDefined();
            return new THREE.Box3().setFromObject(mesh);
        };
        // Seat backs end at z 0.56. The old shelf reached forward to z 0.15.
        const shelf = box('parcelShelf');
        expect(shelf.min.z).toBeGreaterThanOrEqual(0.555);

        const bulkhead = box('rearBulkhead');
        expect(bulkhead.min.z).toBeGreaterThanOrEqual(0.56);
        expect(bulkhead.min.y).toBeLessThanOrEqual(0.35);
        expect(bulkhead.max.y).toBeGreaterThanOrEqual(shelf.min.y);
        expect(bulkhead.max.x - bulkhead.min.x).toBeGreaterThanOrEqual(1.8);
    });
});
