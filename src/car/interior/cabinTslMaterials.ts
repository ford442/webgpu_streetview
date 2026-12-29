/**
 * TSL / NodeMaterial twins of the five production cabin `ShaderMaterial`s.
 *
 * Loaded only from `preloadWebGPUCabinRenderer()` so `three/webgpu` stays a
 * further-lazy chunk. GLSL originals remain the WebGL fallback.
 *
 * Uniform bags match the GLSL `ShaderMaterial.uniforms` shape so Vanity /
 * Rearview / animator / overlay code can write `.uniforms.foo.value` on either
 * backend. Graphs follow the GLSL sources in `src/shaders/` — no known look
 * delta; GPU screenshot A/B is a follow-up outside jsdom.
 */
import * as THREE from 'three';
// `three/tsl` is not resolvable under tsconfig `moduleResolution: "node"`
// (node10 ignores package.json `exports`). `three/webgpu` re-exports the TSL
// namespace and already has a working type path in this repo.
import { MeshBasicNodeMaterial, TSL } from 'three/webgpu';
import type { DashboardGlowUniforms } from '../../shaders/dashboardGlow';
import type { RearviewMirrorUniforms } from '../../shaders/rearviewMirrorGlass';
import type { VanityMirrorUniforms } from '../../shaders/vanityMirror';
import type { WindowWeatherOverlayUniforms } from '../../shaders/windowWeatherOverlay';
import type { CupLiquidUniforms } from '../../shaders/cupLiquid';
import { DROPLET_SHADE } from '../../shaders/glassDroplets';
import { SUN_APERTURE, SUN_PATCH_GAIN, SUN_SHADE_LEVEL } from './sunAperture';
import {
    WorldPlaneClippingGroup,
    createWindshieldPortalTslMaterial,
    dropletField,
    dropletGlint,
    dropletRim,
} from './cabinPortalMaterial';

const {
    Discard,
    Fn,
    If,
    abs,
    atan,
    clamp,
    distance,
    float,
    length,
    max,
    mix,
    positionWorld,
    pow,
    renderGroup,
    select,
    sin,
    smoothstep,
    step,
    texture,
    uniform,
    uv,
    vec2,
    vec3,
    vec4,
} = TSL;

type UniformMaterial<U> = THREE.Material & { uniforms: U };

function withUniforms<U>(material: THREE.Material, uniforms: U): UniformMaterial<U> {
    Object.defineProperty(material, 'uniforms', { value: uniforms, enumerable: true });
    return material as UniformMaterial<U>;
}

function overlayMaterial(): InstanceType<typeof MeshBasicNodeMaterial> {
    const material = new MeshBasicNodeMaterial();
    material.lights = false;
    material.transparent = true;
    material.toneMapped = false;
    return material;
}

let dummyRearTex: THREE.Texture | undefined;
function rearDummyTexture(): THREE.Texture {
    if (!dummyRearTex) {
        const data = new Uint8Array([0, 0, 0, 255]);
        dummyRearTex = new THREE.DataTexture(data, 1, 1);
        dummyRearTex.needsUpdate = true;
    }
    return dummyRearTex;
}

function createVanityMirrorTslMaterial(
    map: THREE.Texture,
    warmthValue = 0.18,
): UniformMaterial<VanityMirrorUniforms> {
    const warmth = uniform(warmthValue);
    const photoGain = uniform(1);
    const tDiffuse = texture(map);
    const material = overlayMaterial();
    material.colorNode = Fn(() => {
        const vUv = uv();
        const flipped = vec2(vUv.x.oneMinus(), vUv.y);
        const sampled = tDiffuse.sample(flipped).rgb;
        const warmed = mix(sampled, sampled.mul(vec3(1.05, 0.98, 0.92)), warmth);
        const edge = smoothstep(float(0.45), float(0.2), distance(vUv, vec2(0.5)));
        return warmed.mul(photoGain).mul(mix(float(0.75), float(1.0), edge));
    })();
    material.opacityNode = float(0.92);
    return withUniforms(material, {
        tDiffuse: tDiffuse,
        warmth: warmth,
        photoGain: photoGain,
    });
}

function createRearviewMirrorTslMaterial(): UniformMaterial<RearviewMirrorUniforms> {
    const glassColor = uniform(new THREE.Vector3());
    const labelColor = uniform(new THREE.Vector3());
    const photoGain = uniform(1);
    const rearAvailable = uniform(0);
    const rearPan = uniform(0);
    const rearFade = uniform(0);
    const dummy = rearDummyTexture();
    const rearTexNode = texture(dummy);

    const material = overlayMaterial();
    material.transparent = false;
    material.colorNode = Fn(() => {
        const vUv = uv();
        const dist = distance(vUv, vec2(0.5));
        const vignette = float(1.0).sub(smoothstep(float(0.25), float(0.72), dist));
        const glass = glassColor.mul(mix(float(0.55), float(1.0), vignette)).toVar();

        const band = smoothstep(float(0.42), float(0.48), vUv.y).mul(
            float(1.0).sub(smoothstep(float(0.52), float(0.58), vUv.y)),
        );
        const bandX = smoothstep(float(0.18), float(0.28), vUv.x).mul(
            float(1.0).sub(smoothstep(float(0.72), float(0.82), vUv.x)),
        );
        glass.assign(mix(glass, labelColor, band.mul(bandX).mul(0.85)));

        If(rearAvailable.greaterThan(0.5), () => {
            const rearUv = vec2(float(1.0).sub(vUv.x).add(rearPan), vUv.y);
            const inside = step(vec2(0.0), rearUv).mul(step(rearUv, vec2(1.0)));
            const coverage = inside.x.mul(inside.y);
            const rear = rearTexNode.sample(clamp(rearUv, 0.0, 1.0)).rgb;
            const dimmed = rear.mul(photoGain).mul(mix(float(0.6), float(1.0), vignette));
            glass.assign(mix(glass, dimmed, clamp(rearFade, 0.0, 1.0).mul(coverage)));
        });

        return glass;
    })();
    material.opacityNode = float(1);

    const rearTexUniform: RearviewMirrorUniforms['rearTex'] = {
        get value() {
            const current = rearTexNode.value as THREE.Texture | undefined;
            return !current || current === dummy ? null : current;
        },
        set value(tex: THREE.Texture | null) {
            rearTexNode.value = tex ?? dummy;
        },
    };

    return withUniforms(material, {
        glassColor: glassColor,
        labelColor: labelColor,
        photoGain: photoGain,
        rearAvailable: rearAvailable,
        rearTex: rearTexUniform,
        rearPan: rearPan,
        rearFade: rearFade,
    });
}

function createWindowWeatherOverlayTslMaterial(glassAspect: number): UniformMaterial<WindowWeatherOverlayUniforms> {
    const timeU = uniform(0);
    const rainIntensity = uniform(0);
    const condensation = uniform(0);
    const wiperPhase = uniform(0);
    const wiperActive = uniform(0);

    const material = overlayMaterial();
    material.depthWrite = false;
    material.depthTest = true;
    material.side = THREE.DoubleSide;
    material.outputNode = Fn(() => {
        const vUv = uv();
        const drop = dropletField(vec2(vUv.x.mul(glassAspect), vUv.y), timeU, rainIntensity, float(1));
        const unit = drop.d.div(drop.rGlass.max(float(1e-5)));

        const mist = condensation.mul(
            float(0.35).add(
                sin(vUv.x.mul(40.0).add(timeU.mul(0.15)))
                    .mul(sin(vUv.y.mul(28.0).sub(timeU.mul(0.1))))
                    .mul(0.25),
            ),
        ).mul(smoothstep(float(0.15), float(0.85), vUv.y))
            .mul(smoothstep(float(0.0), float(0.2), vUv.x))
            .mul(smoothstep(float(1.0), float(0.8), vUv.x));

        const sweep = sin(wiperPhase.mul(3.14159265));
        const pivot = vec2(0.25, 0.02);
        const dir = vUv.sub(pivot);
        const ang = atan(dir.x, dir.y).sub(sweep.mul(0.85));
        const arc = smoothstep(float(0.16), float(0.0), ang.abs()).mul(
            smoothstep(float(0.06), float(0.62), length(dir)),
        );
        const pivot2 = vec2(0.75, 0.02);
        const dir2 = vUv.sub(pivot2);
        const ang2 = atan(dir2.x, dir2.y).add(sweep.mul(0.85));
        const arc2 = smoothstep(float(0.16), float(0.0), ang2.abs()).mul(
            smoothstep(float(0.06), float(0.62), length(dir2)),
        );
        const wiperClear = max(arc, arc2).mul(wiperActive);

        const inside = drop.inside.mul(float(1.0).sub(wiperClear.mul(0.92)));
        const mistCleared = mist.mul(float(1.0).sub(wiperClear.mul(0.75)));

        // A drop shades what is behind it and carries one small glint. It has no
        // colour of its own: painted drops stay daylight-bright at night.
        const [topLo, topHi] = DROPLET_SHADE.topEdges;
        const shade = inside.mul(
            dropletRim(drop.rn).add(smoothstep(float(topLo), float(topHi), unit.y).mul(DROPLET_SHADE.top)),
        );
        const glint = inside.mul(dropletGlint(unit));
        const film = mistCleared.mul(0.35);
        const filmColor = mix(vec3(0.75, 0.88, 1.0), vec3(0.92, 0.95, 1.0), mistCleared);

        // Film, then shade, then glint, as one "over" layer.
        const behindGlint = shade.oneMinus().mul(glint.oneMinus());
        const alpha = film.oneMinus().mul(behindGlint).oneMinus();
        const premultiplied = filmColor.mul(film).mul(behindGlint).add(vec3(glint));
        return vec4(premultiplied.div(alpha.max(float(1e-4))), alpha);
    })();

    const wiperActiveUniform: WindowWeatherOverlayUniforms['wiperActive'] = {
        get value() {
            return (wiperActive.value) > 0.5;
        },
        set value(next: boolean) {
            wiperActive.value = next ? 1 : 0;
        },
    };

    return withUniforms(material, {
        time: timeU,
        rainIntensity: rainIntensity,
        condensation: condensation,
        wiperPhase: wiperPhase,
        wiperActive: wiperActiveUniform,
    });
}

function createCupLiquidTslMaterial(
    color: THREE.ColorRepresentation = 0x3a2010,
): UniformMaterial<CupLiquidUniforms> {
    const timeU = uniform(0);
    const liquidColor = uniform(new THREE.Color(color));
    const fillLevel = uniform(0.62);
    const slosh = uniform(0);

    const material = overlayMaterial();
    material.side = THREE.DoubleSide;
    material.colorNode = Fn(() => {
        const vUv = uv();
        const wave = sin(vUv.x.mul(18.0).add(timeU.mul(1.4)))
            .mul(0.012)
            .add(sin(vUv.y.mul(14.0).sub(timeU.mul(0.9))).mul(0.01));
        const tilt = slosh.mul(sin(vUv.x.mul(3.14159)).mul(0.04));
        const surface = fillLevel.add(wave).add(tilt);
        If(vUv.y.greaterThan(surface), () => {
            Discard();
        });
        const depth = surface.sub(vUv.y);
        const col = mix(liquidColor.mul(0.7), liquidColor, clamp(depth.mul(8.0), 0.0, 1.0));
        const spec = pow(max(float(0.0), float(1.0).sub(vUv.y.sub(surface).abs().mul(40.0))), 3.0).mul(0.35);
        return col.add(spec);
    })();
    material.opacityNode = float(0.88);

    return withUniforms(material, {
        time: timeU,
        liquidColor: liquidColor,
        fillLevel: fillLevel,
        slosh: slosh,
    });
}

function createDashboardGlowTslMaterial(
    uniforms: DashboardGlowUniforms,
): UniformMaterial<DashboardGlowUniforms> {
    const timeU = uniform(uniforms.time.value);
    const intensity = uniform(uniforms.intensity.value);
    const glowColor = uniform(uniforms.glowColor.value.clone());
    const pulseSpeed = uniform(uniforms.pulseSpeed.value);
    const pulseAmount = uniform(uniforms.pulseAmount.value);
    const glowCenter = uniform(uniforms.glowCenter.value.clone());
    const glowRadius = uniform(uniforms.glowRadius.value);
    const ringRadius = uniform(uniforms.ringRadius.value);
    const falloff = uniform(uniforms.falloff.value);

    const live: DashboardGlowUniforms = {
        time: timeU,
        intensity: intensity,
        glowColor: glowColor,
        pulseSpeed: pulseSpeed,
        pulseAmount: pulseAmount,
        glowCenter: glowCenter,
        glowRadius: glowRadius,
        ringRadius: ringRadius,
        falloff: falloff,
    };

    const material = overlayMaterial();
    material.depthWrite = false;
    material.depthTest = true;
    material.blending = THREE.AdditiveBlending;
    // Unlike the GLSL twin, which writes colour × glow itself, a node material
    // multiplies by its opacity when this flag is set. The colour therefore stays
    // plain here: with the glow in it too the halo landed as glow² and the faint
    // ramp levels vanished at High.
    material.premultipliedAlpha = true;
    material.side = THREE.DoubleSide;
    material.colorNode = glowColor;
    material.opacityNode = Fn(() => {
        const dist = abs(length(positionWorld.sub(glowCenter)).sub(ringRadius));
        const glow = float(1.0).sub(smoothstep(float(0.0), glowRadius, dist)).toVar();
        glow.assign(pow(glow, falloff));
        const pulse = float(1.0).add(pulseAmount.mul(sin(timeU.mul(pulseSpeed))));
        glow.assign(glow.mul(pulse).mul(intensity));
        const uvDist = length(uv().sub(vec2(0.5)));
        const vignette = float(1.0).sub(smoothstep(float(0.0), float(0.7), uvDist));
        // A ring's falloff ends inside its quad; only the centre pool needs the edge fade.
        return glow.mul(mix(vignette, float(1.0), step(float(0.0001), ringRadius)));
    })();

    return withUniforms(material, live);
}

/**
 * The sun light's colour, per fragment: its radiance where `sunReachesCabin`
 * says it gets in, and a trace of it in the shade (`sunAperture.ts`, the
 * reference; keep the two in step). Set as the light's
 * `colorNode`, so every lit cabin material gets the shadow without a change of
 * its own, a shadow map or an extra pass.
 *
 * The uniforms are in `renderGroup`, like three's own light uniforms. In the
 * default object group only the first object of each shader would follow the sun
 * (see `PanoEnvironment.refreshMaterials`).
 */
function createSunThroughGlassNode(light: THREE.DirectionalLight, roofShade: () => number) {
    const a = SUN_APERTURE;
    const radiance = uniform(new THREE.Color())
        .setGroup(renderGroup)
        .onRenderUpdate(function () {
            this.value.copy(light.color).multiplyScalar(light.intensity * SUN_PATCH_GAIN);
        });
    const sun = uniform(new THREE.Vector3(0, 1, 0))
        .setGroup(renderGroup)
        .onRenderUpdate(function () {
            this.value.copy(light.position).sub(light.target.position).normalize();
        });
    const roof = uniform(0).setGroup(renderGroup).onRenderUpdate(() => roofShade());

    const edge = (at: number, x: ReturnType<typeof float>) =>
        smoothstep(float(at - a.soft), float(at + a.soft), x);

    return Fn(() => {
        const p = positionWorld;
        const ahead = sun.z.lessThan(0);
        const sx = select(sun.x.lessThan(0), float(-1), float(1));
        const sz = select(ahead, float(-1), float(1));
        const toX = sx.mul(a.sideX).sub(p.x).toVar();
        const toZ = select(ahead, float(a.frontZ), float(a.rearZ)).sub(p.z).toVar();

        const tx = toX.mul(sx).div(max(abs(sun.x), 1e-4)).max(0).toVar();
        const tz = toZ.mul(sz).div(max(abs(sun.z), 1e-4)).max(0).toVar();
        const t = tx.min(tz).toVar();
        const exitY = p.y.add(sun.y.mul(t)).toVar();

        const endSill = select(ahead, float(a.frontSill), float(a.rearSill));
        const sill = select(tx.lessThan(tz), float(a.sideSill), endSill);
        const overSill = smoothstep(sill.sub(a.soft), sill.add(a.soft), exitY);
        const overHeader = edge(a.header, exitY).toVar();

        const planLength = max(length(vec2(sun.x, sun.z)), 1e-4);
        const miss = abs(toX.mul(sun.z).sub(toZ.mul(sun.x))).div(planLength);
        const pillar = edge(a.pillarHalf, miss)
            .oneMinus()
            .mul(step(float(1e-5), t))
            .mul(overHeader.oneMinus());

        const reaches = overSill.mul(overHeader.mul(roof).oneMinus()).mul(pillar.oneMinus());
        return radiance.mul(mix(float(SUN_SHADE_LEVEL), float(1), reaches));
    })();
}

export interface CabinTslApi {
    createVanityMirrorMaterial: typeof createVanityMirrorTslMaterial;
    createRearviewMirrorMaterial: typeof createRearviewMirrorTslMaterial;
    createWindowWeatherOverlayMaterial: typeof createWindowWeatherOverlayTslMaterial;
    /** Windshield portal — only built when the shared device has `clip-distances`. */
    createWindshieldPortalMaterial: typeof createWindshieldPortalTslMaterial;
    /** A `ClippingGroup` whose parent-local planes are re-projected to world space every matrix update. */
    createWorldPlaneClippingGroup: (localPlanes: THREE.Plane[]) => THREE.Object3D;
    createCupLiquidMaterial: typeof createCupLiquidTslMaterial;
    createDashboardGlowMaterial: typeof createDashboardGlowTslMaterial;
    /** `colorNode` for the cabin's sun: direct light only where it comes in through a window. */
    createSunThroughGlassNode: typeof createSunThroughGlassNode;
}

/** @public Read off the dynamic `import()` in `createCabinRenderer.ts` (knip cannot see that). */
export const cabinTslApi: CabinTslApi = {
    createVanityMirrorMaterial: createVanityMirrorTslMaterial,
    createRearviewMirrorMaterial: createRearviewMirrorTslMaterial,
    createWindowWeatherOverlayMaterial: createWindowWeatherOverlayTslMaterial,
    createWindshieldPortalMaterial: createWindshieldPortalTslMaterial,
    createWorldPlaneClippingGroup: (localPlanes) => new WorldPlaneClippingGroup(localPlanes),
    createCupLiquidMaterial: createCupLiquidTslMaterial,
    createDashboardGlowMaterial: createDashboardGlowTslMaterial,
    createSunThroughGlassNode,
};
