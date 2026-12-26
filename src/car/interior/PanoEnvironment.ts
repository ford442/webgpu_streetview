import * as THREE from 'three';
import { type CabinRenderer } from './createCabinRenderer';
import { getCabinMaterialBackend } from './cabinMaterialBackend';
import { createCabinPmrem, type CabinEnvTarget, type CabinPmrem } from './cabinPmrem';
import { carRelativeBearing } from '../../config/carSpatialModel';

/**
 * Car turn (radians) worth re-uploading every object's IBL rotation for: 2°. Even
 * the chrome blurs the pano far more than that, and a refresh costs a millisecond
 * or two of JS, so slow steering should not pay it on every frame.
 */
const ROTATION_REFRESH_STEP = Math.PI / 90;

/**
 * PanoEnvironment
 *
 * Turns a low-res equirect image of the current Street View panorama into the
 * scene's IBL environment via PMREM, so interior materials reflect the actual
 * surroundings instead of a canned studio box.
 *
 * - The PMREM render target from the previous pano is disposed on every swap.
 * - Heading alignment is `scene.environmentRotation` (Y), not a pixel blit of
 *   the equirect: three samples equirect maps with u=0.5 at world +X, and the
 *   source image has `centerHeading` at u=0.5. The scene is the car's frame
 *   (it never yaws), so the bearing used is relative to the car's nose
 *   (`setCarHeading`).
 * - Night dim is `scene.environmentIntensity`. Note that on both backends the
 *   *scene* environment ignores a material's authored `envMapIntensity`
 *   entirely (WebGLRenderer overwrites that uniform with
 *   `scene.environmentIntensity`; the node path picks one or the other in
 *   `MaterialProperties.js`) — authored values only bite when a material sets
 *   its own `envMap`, which no cabin material does. So there is nothing to
 *   scale per material. On WebGPU the materials still have to be told that the
 *   scene value moved: see `refreshMaterials`.
 */
export class PanoEnvironment {
    private pmrem: CabinPmrem | null = null;
    private currentRT: CabinEnvTarget | null = null;
    private intensity = 1;
    private centerHeading = 0;
    private carHeading = 0;
    /** IBL rotation the materials were last refreshed for. */
    private refreshedRotation = 0;

    constructor(
        private readonly renderer: CabinRenderer,
        private scene: THREE.Scene
    ) {
        this.scene.environmentIntensity = this.intensity;
    }

    /**
     * Replace the scene environment with a PMREM-filtered version of the given
     * equirect pano image. `centerHeading` is the compass heading (degrees) at
     * the horizontal centre of the image.
     *
     * Works on both cabin backends — `cabinPmrem.ts` picks the PMREM generator
     * that matches the renderer. Only called on pano hops, so the renderer is
     * long since initialized and the synchronous path is safe.
     */
    public setFromEquirect(equirect: HTMLCanvasElement, centerHeading: number): void {
        const texture = new THREE.CanvasTexture(equirect);
        texture.mapping = THREE.EquirectangularReflectionMapping;
        texture.colorSpace = THREE.SRGBColorSpace;

        if (!this.pmrem) this.pmrem = createCabinPmrem(this.renderer);
        if (!this.pmrem) {
            texture.dispose();
            return;
        }
        const newRT = this.pmrem.fromEquirectangular(texture);
        texture.dispose();

        const oldEnv = this.scene.environment;
        this.scene.environment = newRT.texture;
        this.centerHeading = centerHeading;
        this.applyRotation();
        // Dispose the previous pano's render target; the very first swap
        // replaces the static studio env texture from LightingBuilder instead.
        if (this.currentRT) this.currentRT.dispose();
        else if (oldEnv) oldEnv.dispose();
        this.currentRT = newRT;

        // Re-assert the current dim level in case it was set before the first
        // pano arrived (a fresh scene defaults to 1).
        this.scene.environmentIntensity = this.intensity;
    }

    /**
     * Car compass heading (degrees). The cabin scene is the car's frame, so the
     * IBL is turned to the pano's bearing *relative to the car's nose*.
     */
    public setCarHeading(carHeading: number): void {
        if (carHeading === this.carHeading) return;
        this.carHeading = carHeading;
        if (!this.currentRT) return;
        this.applyRotation();
        const rotation = this.scene.environmentRotation.y;
        if (Math.abs(rotation - this.refreshedRotation) < ROTATION_REFRESH_STEP) return;
        this.refreshedRotation = rotation;
        this.refreshMaterials();
    }

    private applyRotation(): void {
        this.scene.environmentRotation.y = headingRotationY(
            carRelativeBearing(this.centerHeading, this.carHeading),
        );
    }

    /**
     * Scale the environment contribution (1 = authored daytime look, lower =
     * night). No-op below a 1% change.
     */
    public setIntensity(factor: number): void {
        const clamped = Math.max(0, Math.min(1, factor));
        if (Math.abs(clamped - this.intensity) < 0.01) return;
        this.intensity = clamped;
        this.scene.environmentIntensity = clamped;
        this.refreshMaterials();
    }

    /**
     * Make every cabin object take the scene's new IBL level / rotation.
     *
     * three's WebGPU renderer re-uploads an object's uniforms only when its
     * `NodeMaterialObserver` sees a change, and that compares the material and
     * the matrix, never `scene.environmentIntensity` / `environmentRotation`.
     * Only the first object of each shader followed them; the dash, doors, wheel
     * and pillars kept the level they were first drawn with until the next hop
     * swapped the texture. Pressing Night by day left them in full daylight.
     *
     * `envMapIntensity` is on the observer's list and unused here (see the class
     * comment), so a step too small to matter is the signal. It only ever goes
     * up: two refreshes before one render must not cancel out.
     */
    private refreshMaterials(): void {
        if (getCabinMaterialBackend() !== 'webgpu') return; // WebGL re-reads the scene every frame
        const seen = new Set<THREE.Material>();
        this.scene.traverse((object) => {
            const { material } = object as THREE.Mesh;
            if (!material) return;
            for (const mat of Array.isArray(material) ? material : [material]) {
                if (seen.has(mat) || !(mat instanceof THREE.MeshStandardMaterial)) continue;
                seen.add(mat);
                mat.envMapIntensity += 1e-9;
            }
        });
    }

    public dispose(): void {
        if (this.currentRT) {
            this.currentRT.dispose();
            this.currentRT = null;
        }
        if (this.pmrem) {
            this.pmrem.dispose();
            this.pmrem = null;
        }
    }
}

/**
 * Y rotation (radians) that puts compass heading `centerHeading` — the middle
 * column of the equirect — back where it belongs in world space.
 *
 * three samples equirect maps as `u = atan2(dir.z, dir.x) / 2π + 0.5`, so
 * u=0.5 is world +X, which is compass east (heading 90°) in this scene's frame
 * (heading H maps to `(sin H, 0, -cos H)`). `environmentRotation` rotates the
 * lookup direction, and a Y rotation by `a` shifts the sampled angle by `-a`,
 * which is exactly the old `(centerHeading - 90)/360 * width` pixel shift.
 */
export function headingRotationY(centerHeading: number): number {
    return THREE.MathUtils.degToRad(centerHeading - 90);
}
