import * as THREE from 'three';
import { type VehicleConfig } from '../VehicleManager';
import { createGlassMaterial } from './glassMaterial';
import { type CabinGlowSprite } from './CabinEmitterGlow';
import { shadeFromSky } from './skyOcclusion';
import { applyHeadlinerBounce, buildDomeLamp, buildHeaderLamp } from './CabinDomeLamp';

/** Half height of the dome switch tile; its top face touches the headliner. */
const DOME_SWITCH_HALF_HEIGHT = 0.004;

/**
 * Lower body panels (metres, car-body space): they join the floor (y 0.35) to the
 * door cards (bottom y 0.4, front z -0.9) and close the cabin behind the dash
 * block (back face z -1.25) and up to the rear bulkhead (z 0.65).
 */
const LOWER_BODY = {
    halfW: 1.0,
    floorY: 0.34,
    sillTop: 0.42,
    /** Just under the dash block's top, so nothing shows above it. */
    top: 0.98,
    doorFront: -0.88,
    front: -1.245,
    rear: 0.66,
} as const;

export interface CarInteriorShellResult {
    domeLightFixtureMesh: THREE.Mesh;
    domeSwitchMesh: THREE.Mesh;
    /** Dome glow sprite, when quality allows one. Appended to the shared list. */
    glowSprites: CabinGlowSprite[];
    /** Roof material that shows the dome's bounce; null on a vehicle without a roof. */
    headlinerMat: THREE.MeshStandardMaterial | null;
}

/**
 * The cabin box itself: floor, floor mats, roof, and the dome light.
 *
 * The dome lamp, its glow and its switch all mount on `roofGroup`, so they ride
 * the roof open/close animation. A vehicle without a roof gets map lamps on the
 * windshield header instead (`buildHeaderLamp`), on the car body.
 * Emissive intensities start at 0 — `CarInteriorLightingManager` raises them.
 */
export class CarInteriorShellBuilder {
    private headlinerMat: THREE.MeshStandardMaterial | null = null;
    /** Underside of the roof: the slab at 1.6, or the Cortianics glass at 1.58. */
    private readonly headlinerY: number;

    constructor(
        private interiorGroup: THREE.Group,
        private roofGroup: THREE.Group,
        private vehicleConfig: VehicleConfig,
        private quality: 'high' | 'medium' | 'low',
        private reducedMotion: boolean = false,
    ) {
        this.headlinerY = vehicleConfig.type === 'cortianics' ? 1.57 : 1.575;
    }

    /** Floor, mats, and roof. Runs before the variant plugins. */
    public buildCabin(): void {
        this.buildFloor();
        this.buildLowerBody();
        this.buildFloorMats();
        if (this.vehicleConfig.hasRoof) this.buildRoof();
    }

    /**
     * Dome lamp, its glow sprite, and its switch. Kept separate from
     * `buildCabin` because it is the last thing built, so its glow sprite lands
     * at the end of the shared list the lighting manager walks.
     */
    public buildDomeLight(): CarInteriorShellResult {
        return this.buildDomeLightFixture();
    }

    private buildFloor(): void {
        const floorGeo = new THREE.PlaneGeometry(2.0, 2.5);
        const floorMat = new THREE.MeshStandardMaterial({
            color: 0x141414,
            roughness: 0.97,
            metalness: 0.0,
            side: THREE.DoubleSide,
        });
        shadeFromSky(floorMat, 'footwell', this.vehicleConfig.hasRoof);
        const floor = new THREE.Mesh(floorGeo, floorMat);
        floor.rotation.set(-Math.PI / 2, 0, 0);
        floor.position.set(0, 0.35, 0);
        this.interiorGroup.add(floor);
    }

    /**
     * Firewall, footwell sides and sills. The door cards start at y 0.4 and
     * z -0.9 and the dash block ends at y 0.6, so without these the road showed
     * through under the dash, beside the cluster and along the door bottoms: at
     * night with the headlights on, those slivers were the brightest thing in
     * the cabin. Built at every quality tier.
     */
    private buildLowerBody(): void {
        const trimMat = new THREE.MeshStandardMaterial({
            name: 'lowerBodyTrim',
            color: 0x141414,
            roughness: 0.95,
            metalness: 0.0,
        });
        shadeFromSky(trimMat, 'footwell', this.vehicleConfig.hasRoof);
        const { floorY, sillTop, doorFront, front, rear, halfW, top } = LOWER_BODY;
        const panel = (name: string, w: number, h: number, d: number, x: number, y: number, z: number) => {
            const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), trimMat);
            mesh.name = name;
            mesh.position.set(x, y, z);
            this.interiorGroup.add(mesh);
        };

        panel('firewall', halfW * 2, top - floorY, 0.02, 0, (top + floorY) / 2, front);
        for (const side of [-1, 1]) {
            panel(
                'footwellSide', 0.06, top - floorY, doorFront - front,
                side * halfW, (top + floorY) / 2, (doorFront + front) / 2,
            );
            panel(
                'sill', 0.08, sillTop - floorY, rear - doorFront,
                side * halfW, (sillTop + floorY) / 2, (rear + doorFront) / 2,
            );
        }
    }

    private buildFloorMats(): void {
        if (this.quality === 'low') return;

        const matMaterial = new THREE.MeshStandardMaterial({
            color: 0x1f1f1f,
            roughness: 0.85,
            metalness: 0.0,
        });
        shadeFromSky(matMaterial, 'footwell', this.vehicleConfig.hasRoof);

        const driverMatShape = new THREE.Shape();
        driverMatShape.moveTo(-0.42, 0.05);
        driverMatShape.lineTo(0.08, 0.05);
        driverMatShape.lineTo(0.12, 0.55);
        driverMatShape.quadraticCurveTo(0.1, 0.7, -0.1, 0.72);
        driverMatShape.lineTo(-0.38, 0.72);
        driverMatShape.quadraticCurveTo(-0.45, 0.4, -0.42, 0.05);

        const driverMatGeo = new THREE.ExtrudeGeometry(driverMatShape, {
            depth: 0.008,
            bevelEnabled: true,
            bevelThickness: 0.004,
            bevelSize: 0.004,
            bevelSegments: 2,
        });

        const driverMat = new THREE.Mesh(driverMatGeo, matMaterial);
        driverMat.rotation.x = -Math.PI / 2;
        driverMat.position.set(-0.35, 0.355, 0.15);
        this.interiorGroup.add(driverMat);

        const passMatShape = new THREE.Shape();
        passMatShape.moveTo(0.42, 0.05);
        passMatShape.lineTo(-0.08, 0.05);
        passMatShape.lineTo(-0.12, 0.55);
        passMatShape.quadraticCurveTo(-0.1, 0.7, 0.1, 0.72);
        passMatShape.lineTo(0.38, 0.72);
        passMatShape.quadraticCurveTo(0.45, 0.4, 0.42, 0.05);

        const passMatGeo = new THREE.ExtrudeGeometry(passMatShape, {
            depth: 0.008,
            bevelEnabled: true,
            bevelThickness: 0.004,
            bevelSize: 0.004,
            bevelSegments: 2,
        });

        const passMat = new THREE.Mesh(passMatGeo, matMaterial);
        passMat.rotation.x = -Math.PI / 2;
        passMat.position.set(0.35, 0.355, 0.15);
        this.interiorGroup.add(passMat);
    }

    private buildRoof(): void {
        if (this.vehicleConfig.type === 'cortianics') {
            const roofFrameGeo = new THREE.BoxGeometry(2.0, 0.04, 2.0);
            const roofFrameMat = new THREE.MeshStandardMaterial({
                color: 0x0f1012,
                roughness: 0.82,
                metalness: 0.06,
                envMapIntensity: 0.12,
                side: THREE.DoubleSide,
            });
            applyHeadlinerBounce(roofFrameMat, 2.0, 2.0);
            this.headlinerMat = roofFrameMat;
            const roofFrame = new THREE.Mesh(roofFrameGeo, roofFrameMat);
            roofFrame.position.set(0, 1.62, 0);
            this.roofGroup.add(roofFrame);

            const panoramicGlass = new THREE.Mesh(
                new THREE.BoxGeometry(1.55, 0.02, 1.55),
                createGlassMaterial('#7f9cb0', 0.12),
            );
            panoramicGlass.name = 'CortianicsPanoramicRoof';
            panoramicGlass.position.set(0, 1.58, 0);
            this.roofGroup.add(panoramicGlass);
            return;
        }

        const roofGeo = new THREE.BoxGeometry(2.0, 0.05, 2.0);
        const roofMat = new THREE.MeshStandardMaterial({
            color: 0x1e1e1e,
            roughness: 0.88,
            metalness: 0.02,
            envMapIntensity: 0.1,
            side: THREE.DoubleSide,
        });
        applyHeadlinerBounce(roofMat, 2.0, 2.0);
        this.headlinerMat = roofMat;
        const roof = new THREE.Mesh(roofGeo, roofMat);
        roof.position.set(0, 1.6, 0);
        this.roofGroup.add(roof);
    }

    private buildDomeLightFixture(): CarInteriorShellResult {
        const roofed = this.vehicleConfig.hasRoof;
        const switchSize = roofed ? 0.04 : 0.022;
        const switchGeo = new THREE.BoxGeometry(switchSize, DOME_SWITCH_HALF_HEIGHT * 2, switchSize);
        const switchMat = new THREE.MeshStandardMaterial({
            color: 0x333333, roughness: 0.7, metalness: 0.1,
            emissive: 0x111100, emissiveIntensity: 0,
        });
        const domeSwitchMesh = new THREE.Mesh(switchGeo, switchMat);
        domeSwitchMesh.name = 'domeSwitch';

        if (!roofed) {
            const headerLens = buildHeaderLamp(this.interiorGroup, domeSwitchMesh);
            return { domeLightFixtureMesh: headerLens, domeSwitchMesh, glowSprites: [], headlinerMat: null };
        }

        const { lens, glowSprites } = buildDomeLamp({
            mount: this.roofGroup,
            headlinerY: this.headlinerY,
            quality: this.quality,
            reducedMotion: this.reducedMotion,
        });
        domeSwitchMesh.position.set(-0.15, this.headlinerY - DOME_SWITCH_HALF_HEIGHT, -0.1);
        this.roofGroup.add(domeSwitchMesh);

        return { domeLightFixtureMesh: lens, domeSwitchMesh, glowSprites, headlinerMat: this.headlinerMat };
    }
}
