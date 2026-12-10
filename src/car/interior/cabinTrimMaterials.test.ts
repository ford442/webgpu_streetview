/**
 * Which cabin parts are metal. The column shroud, wiper stalk, mirror stem and
 * wiper arms are plastic in a real car; on the shared brushed-aluminium
 * `metal` they read as a pale pipe under the wheel (the brightest non-emitter
 * in the driver's view by day) and caught the lap-level dash spill at night.
 * They take the pillar/door trim (`frame`), which follows the vehicle theme.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { VEHICLE_LIST } from '../VehicleManager';
import { WIPER_STALK_MESH } from './CabinControls';
import type { CarInteriorMaterials } from './CarInteriorMaterials';
import { CarInteriorGlazingBuilder } from './CarInteriorGlazingBuilder';
import { CarInteriorSteeringBuilder } from './CarInteriorSteeringBuilder';

function sentinelMaterials(): CarInteriorMaterials {
    const named = (name: string) => Object.assign(new THREE.MeshStandardMaterial(), { name });
    return {
        dashboard: named('dashboard'),
        leather: named('leather'),
        metal: named('metal'),
        frame: named('frame'),
        glass: named('glass'),
        mirror: named('mirror'),
        accent: named('accent'),
        chrome: Object.assign(new THREE.MeshPhysicalMaterial(), { name: 'chrome' }),
    };
}

const materialOf = (root: THREE.Object3D, name: string): string => {
    const mesh = root.getObjectByName(name) as THREE.Mesh | undefined;
    expect(mesh, `${name} is built`).toBeDefined();
    return (mesh!.material as THREE.Material).name;
};

describe('cabin plastic trim is not brushed metal', () => {
    it.each(VEHICLE_LIST.filter((v) => v.hasSteeringWheel).map((v) => [v.type, v] as const))(
        '%s: steering column and wiper stalk are trim plastic',
        (_type, config) => {
            const group = new THREE.Group();
            new CarInteriorSteeringBuilder(group, sentinelMaterials(), config).build();
            expect(materialOf(group, 'steeringColumn')).toBe('frame');
            expect(materialOf(group, WIPER_STALK_MESH)).toBe('frame');
        },
    );

    it('rearview mirror stem and wiper arms are trim plastic', () => {
        const group = new THREE.Group();
        const glazing = new CarInteriorGlazingBuilder(group, sentinelMaterials(), 'medium');
        glazing.build();
        glazing.buildWipers();
        expect(materialOf(group, 'rearviewMirrorStem')).toBe('frame');
        expect(materialOf(group, 'wiperArmL')).toBe('frame');
        expect(materialOf(group, 'wiperArmR')).toBe('frame');
    });
});
