import * as THREE from 'three';
import { type VehicleConfig } from '../VehicleManager';
import { resolveGaugeLayout, resolveSteeringWheel } from '../vehicleLayout';
import type { CarInteriorMaterials } from './CarInteriorMaterials';

export interface CarInteriorSteeringResult {
    steeringWheelGroup: THREE.Group;
    /** Wiper stalk lever — absent on vehicles without a steering wheel. */
    wiperStalkMesh: THREE.Mesh;
    wiperStalkPivot: THREE.Group;
}

/** Rim tube radius as a fraction of the rim radius (~17 mm on a 360 mm wheel). */
const RIM_TUBE = 0.095;
/** Horn-pad radius as a fraction of the rim radius. */
const HUB_RADIUS = 0.3;
/**
 * Spoke directions in the wheel plane (radians, 0 = driver's right). The two
 * side spokes droop 15 degrees and the third points down, so nothing crosses the
 * upper half of the rim.
 */
export const SPOKE_ANGLES = [-Math.PI / 12, Math.PI + Math.PI / 12, -Math.PI / 2] as const;

/**
 * Unit vector along the steering column, pointing out of the wheel toward the
 * driver, for a column raked `tilt` radians back from vertical.
 */
export function steeringAxis(tilt: number): { y: number; z: number } {
    return { y: Math.cos(tilt), z: Math.sin(tilt) };
}

/**
 * Steering wheel, column, and the wiper stalk hanging off it.
 *
 * Geometry is laid out around `resolveSteeringWheel(vehicleConfig)` so each
 * vehicle's rim radius, rake, and wheel position stay in `vehicleLayout.ts`
 * rather than being duplicated per variant here.
 */
export class CarInteriorSteeringBuilder {
    constructor(
        private interiorGroup: THREE.Group,
        private materials: CarInteriorMaterials,
        private vehicleConfig: VehicleConfig,
    ) {}

    public build(): CarInteriorSteeringResult {
        const wheelCfg = resolveSteeringWheel(this.vehicleConfig);
        const R = wheelCfg.rimRadius;
        const axis = steeringAxis(wheelCfg.tilt);

        // The group's local +Z is the column axis, so the rim, hub and spokes
        // are laid out flat in its XY plane and the animator's `rotation.z`
        // turns the wheel about its own axis. The rim used to be tilted on its
        // own inside an upright group: it lay at right angles to the hub,
        // edge-on to the driver, straight across the instrument cluster.
        const steeringWheelGroup = new THREE.Group();
        steeringWheelGroup.name = 'SteeringWheel';
        steeringWheelGroup.position.set(
            wheelCfg.position.x,
            wheelCfg.position.y,
            wheelCfg.position.z,
        );
        steeringWheelGroup.rotation.set(wheelCfg.tilt - Math.PI / 2, 0, 0);
        this.interiorGroup.add(steeringWheelGroup);

        // Handled leather has a sheen. At roughness 0.62 / env 0.3 the rim had
        // no highlight at all and read as a flat cutout in daylight; this lets
        // the sky through the windshield draw a soft line along the tube.
        const wheelRimMat = new THREE.MeshStandardMaterial({
            name: 'steeringWheelRim',
            color: 0x2a2622,
            roughness: 0.46,
            metalness: 0.04,
            envMapIntensity: 0.9,
        });

        const wheel = new THREE.Mesh(new THREE.TorusGeometry(R, R * RIM_TUBE, 12, 40), wheelRimMat);
        wheel.name = 'steeringWheelRim';
        steeringWheelGroup.add(wheel);

        const hitGeo = new THREE.TorusGeometry(R * 0.9, R * 0.14, 8, 24);
        const hitMesh = new THREE.Mesh(
            hitGeo,
            new THREE.MeshBasicMaterial({ visible: false }),
        );
        hitMesh.name = 'SteeringWheelHit';
        steeringWheelGroup.add(hitMesh);

        // Horn pad: a shallow chamfered puck facing the driver, in the rim's
        // own leather. In the dash material it was a pale disc in front of the
        // dials (white in the clinical lab), and the dome lamp lit it first.
        const hubR = R * HUB_RADIUS;
        const hub = new THREE.Mesh(
            new THREE.CylinderGeometry(hubR * 0.86, hubR, 0.03, 24),
            wheelRimMat,
        );
        hub.name = 'steeringWheelHub';
        hub.rotation.set(Math.PI / 2, 0, 0);
        steeringWheelGroup.add(hub);

        // Spokes are the wheel's own moulding, not chrome bars: as brushed
        // metal they were the palest thing in front of the dials. They leave
        // the top half of the rim open, which is where the cluster shows.
        const spokeLen = R * (1 - RIM_TUBE) - hubR * 0.8;
        const spokeMid = hubR * 0.8 + spokeLen / 2;
        for (const angle of SPOKE_ANGLES) {
            const spoke = new THREE.Mesh(new THREE.BoxGeometry(spokeLen, R * 0.17, 0.014), wheelRimMat);
            spoke.name = 'steeringWheelSpoke';
            spoke.position.set(Math.cos(angle) * spokeMid, Math.sin(angle) * spokeMid, -0.004);
            spoke.rotation.set(0, 0, angle);
            steeringWheelGroup.add(spoke);
        }

        // Column shroud and stalk are moulded plastic in a real car, so they
        // share the pillar/door trim (`frame`, which follows the theme). As
        // brushed aluminium they read as a pale pipe under the wheel, brighter
        // than the dash and rim around them by day, and the lap-level dash
        // spill lit them at night (cabinTrimMaterials.test.ts).
        // The shroud runs down the wheel's axis from behind the hub into the
        // cluster well, so from the seat it is hidden by the horn pad.
        const gaugeZ = resolveGaugeLayout(this.vehicleConfig).speed.z;
        const columnLen = Math.max(0.12, (wheelCfg.position.z - gaugeZ - 0.02) / axis.z);
        const columnGeo = new THREE.CylinderGeometry(0.032, 0.034, columnLen, 12);
        const column = new THREE.Mesh(columnGeo, this.materials.frame);
        column.name = 'steeringColumn';
        const columnMid = columnLen / 2 + 0.012;
        column.position.set(
            wheelCfg.position.x,
            wheelCfg.position.y - axis.y * columnMid,
            wheelCfg.position.z - axis.z * columnMid,
        );
        column.rotation.set(wheelCfg.tilt, 0, 0);
        this.interiorGroup.add(column);

        // Stalk root: on the shroud just behind the rim, a little below the
        // wheel's centre line so it sits behind the right spoke, not the tacho.
        const stalkBack = 0.07;
        const stalkDrop = 0.022;
        const { wiperStalkMesh, wiperStalkPivot } = this.buildWiperStalk(
            {
                x: wheelCfg.position.x + 0.03,
                y: wheelCfg.position.y - axis.y * stalkBack - axis.z * stalkDrop,
                z: wheelCfg.position.z - axis.z * stalkBack + axis.y * stalkDrop,
            },
            wheelCfg.tilt,
        );

        return { steeringWheelGroup, wiperStalkMesh, wiperStalkPivot };
    }

    /**
     * Wiper stalk on the right of the steering column. The pivot group carries
     * the column tilt so the detent rotation applied by the micro-interaction
     * layer reads as a clean up/down flick.
     */
    private buildWiperStalk(
        root: { x: number; y: number; z: number },
        tilt: number,
    ): { wiperStalkMesh: THREE.Mesh; wiperStalkPivot: THREE.Group } {
        const pivot = new THREE.Group();
        pivot.position.set(root.x, root.y, root.z);
        pivot.rotation.set(tilt, 0, 0);
        this.interiorGroup.add(pivot);

        const stalkGeo = new THREE.CylinderGeometry(0.008, 0.01, 0.16, 8);
        const stalk = new THREE.Mesh(stalkGeo, this.materials.frame);
        // Lay the cylinder along +X so it cantilevers out of the column.
        stalk.geometry.rotateZ(Math.PI / 2);
        stalk.geometry.translate(0.08, 0, 0);
        stalk.name = 'wiperStalk';
        pivot.add(stalk);

        const tipGeo = new THREE.SphereGeometry(0.012, 10, 8);
        const tip = new THREE.Mesh(tipGeo, this.materials.accent);
        tip.position.set(0.165, 0, 0);
        stalk.add(tip);

        return { wiperStalkMesh: stalk, wiperStalkPivot: pivot };
    }
}
