// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as THREE from 'three';
import { LimoAtmosphere } from '../limousine/LimoAtmospherePlugin';
import { ScienceLabAtmosphere } from '../scienceLab/ScienceLabAtmosphere';

/** Nearest the windshield plane gets to the rear plugins (`CarInteriorGlazingBuilder`: z -0.88). */
const WINDSHIELD_Z = -0.88;

const lightsUnder = (group: THREE.Group): THREE.Light[] => {
    const lights: THREE.Light[] = [];
    group.updateMatrixWorld(true);
    group.traverse((o) => { if (o instanceof THREE.Light) lights.push(o); });
    return lights;
};
/** Ambient, hemisphere and directional lights: no distance falloff, so they light the whole cabin. */
const unboundedLevel = (group: THREE.Group): number =>
    lightsUnder(group)
        .filter((l) => !(l instanceof THREE.PointLight || l instanceof THREE.SpotLight))
        .reduce((sum, l) => sum + l.intensity, 0);
const settle = (plugin: { setNightFactor(n: number): void }, night: number) => {
    for (let i = 0; i < 400; i++) plugin.setNightFactor(night);
};

/**
 * Pins the PR2 fold-in: the limo/lab atmosphere used to live in orphan
 * `LimousineMode` / `ScienceLabInterior` classes that owned a private
 * `THREE.WebGLRenderer` + canvas nothing on the live path ever called (see
 * #239/#236 follow-up). They're now scene plugins — same pattern as
 * `ConvertibleMode` — that share the cabin's `interiorGroup` instead.
 */
describe('car variants — no orphan renderer', () => {
    it('never constructs a THREE.WebGLRenderer under src/car/variants/', () => {
        const variantsDir = path.resolve(__dirname, '..');
        const offenders: string[] = [];

        const walk = (dir: string) => {
            for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
                const full = path.join(dir, entry.name);
                if (entry.isDirectory()) {
                    walk(full);
                } else if (/\.tsx?$/.test(entry.name) && !entry.name.includes('.test.')) {
                    const contents = fs.readFileSync(full, 'utf8');
                    if (contents.includes('new THREE.WebGLRenderer')) {
                        offenders.push(path.relative(variantsDir, full));
                    }
                }
            }
        };
        walk(variantsDir);

        expect(offenders).toEqual([]);
    });
});

describe('LimoAtmosphere — scene plugin, not a second cabin', () => {
    it('is only visible for the limousine vehicle type', () => {
        const interiorGroup = new THREE.Group();
        const atmosphere = new LimoAtmosphere(interiorGroup, 'sedan');
        expect(interiorGroup.getObjectByName('limoAtmosphere')?.visible).toBe(false);

        atmosphere.setVehicleType('limousine');
        expect(interiorGroup.getObjectByName('limoAtmosphere')?.visible).toBe(true);

        atmosphere.setVehicleType('science-lab');
        expect(interiorGroup.getObjectByName('limoAtmosphere')?.visible).toBe(false);
    });

    it('survives interiorGroup.clear() by re-attaching, not rebuilding', () => {
        const interiorGroup = new THREE.Group();
        const atmosphere = new LimoAtmosphere(interiorGroup, 'limousine');
        const root = interiorGroup.getObjectByName('limoAtmosphere');
        expect(root).toBeDefined();

        // `rebuildCarInteriorForVehicle` clears interiorGroup on every vehicle switch.
        interiorGroup.clear();
        expect(interiorGroup.getObjectByName('limoAtmosphere')).toBeUndefined();

        atmosphere.attachToCabin();
        // Same object re-parented, not a fresh rebuild.
        expect(interiorGroup.getObjectByName('limoAtmosphere')).toBe(root);
        expect(root?.visible).toBe(true);
    });

    it('toggles partition/mood-lighting/intercom state', () => {
        const atmosphere = new LimoAtmosphere(new THREE.Group(), 'limousine');
        expect(atmosphere.togglePartition()).toBe(true);
        expect(atmosphere.togglePartition()).toBe(false);
        expect(atmosphere.toggleIntercom()).toBe(true);
        atmosphere.setMoodLighting('party');
        expect(atmosphere.getState().moodLighting).toBe('party');
    });
});

describe('ScienceLabAtmosphere — scene plugin, not a second cabin', () => {
    it('is only visible for the science-lab vehicle type', () => {
        const interiorGroup = new THREE.Group();
        const atmosphere = new ScienceLabAtmosphere(interiorGroup);
        atmosphere.setVehicleType('sedan');
        expect(interiorGroup.getObjectByName('scienceLabAtmosphere')?.visible).toBe(false);

        atmosphere.setVehicleType('science-lab');
        expect(interiorGroup.getObjectByName('scienceLabAtmosphere')?.visible).toBe(true);
    });

    it('survives interiorGroup.clear() by re-attaching, not rebuilding', () => {
        const interiorGroup = new THREE.Group();
        const atmosphere = new ScienceLabAtmosphere(interiorGroup);
        const root = interiorGroup.getObjectByName('scienceLabAtmosphere');

        interiorGroup.clear();
        expect(interiorGroup.getObjectByName('scienceLabAtmosphere')).toBeUndefined();

        atmosphere.attachToCabin();
        expect(interiorGroup.getObjectByName('scienceLabAtmosphere')).toBe(root);
    });

    it('toggles UV light and equipment state', () => {
        const atmosphere = new ScienceLabAtmosphere(new THREE.Group());
        expect(atmosphere.toggleUVLight()).toBe(true);
        expect(atmosphere.toggleUVLight()).toBe(false);
        expect(atmosphere.toggleEquipment()).toBe(false);
        expect(atmosphere.getState().equipmentActive).toBe(false);
    });
});

describe('variant lights stay out of the front cabin at night', () => {
    const plugins = {
        limousine: (g: THREE.Group) => new LimoAtmosphere(g, 'limousine'),
        'science-lab': (g: THREE.Group) => new ScienceLabAtmosphere(g),
    };

    it.each(Object.entries(plugins))('%s: broad fill leaves with the sun and comes back by day', (_name, make) => {
        const group = new THREE.Group();
        const plugin = make(group);
        const day = unboundedLevel(group);
        expect(day).toBeGreaterThan(0);

        settle(plugin, 1);
        expect(unboundedLevel(group)).toBeCloseTo(0, 6);
        settle(plugin, 0);
        expect(unboundedLevel(group)).toBeCloseTo(day, 6);
    });

    it.each(Object.entries(plugins))('%s: point lamps do not reach the windshield', (_name, make) => {
        const group = new THREE.Group();
        make(group);
        const lamps = lightsUnder(group).filter(
            (l): l is THREE.PointLight => l instanceof THREE.PointLight && l.intensity > 0,
        );
        expect(lamps.length).toBeGreaterThan(0);
        for (const lamp of lamps) {
            const z = lamp.getWorldPosition(new THREE.Vector3()).z;
            expect(lamp.distance).toBeGreaterThan(0); // 0 = infinite range in Three
            expect(lamp.distance).toBeLessThan(z - WINDSHIELD_Z);
        }
    });

    it('changing the limo mood at night does not bring the ambient back', () => {
        const group = new THREE.Group();
        const limo = new LimoAtmosphere(group, 'limousine');
        settle(limo, 1);
        limo.setMoodLighting('business');
        expect(unboundedLevel(group)).toBeCloseTo(0, 6);
    });
});
