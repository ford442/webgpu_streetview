import * as THREE from 'three';
import { setCabinGlowState } from './MaterialFactory';
import { setCabinGlowLevel, type CabinGlowSprite } from './CabinEmitterGlow';
import {
    cabinEmitterTargets,
    cabinFillTargets,
    headlightsSpotIntensity,
    dayIblLevel,
    dialHaloLevel,
    domeGlowLevel,
    edgeWashLevel,
    goldenHourFactor,
    headlinerBounceLevel,
    iblIntensityFromNight,
    overcastTint,
    skyGrade,
    stripGlowLevel,
    sunBaseIntensityFromStrength,
    sunNightFactorFromAltitude,
    sunIntensityUnderWeather,
    sunSideFromBearing,
    sunStrengthFromAltitude,
    type SkyGrade,
} from './cabinLightingRamps';
import { frameNow } from '../../xr/frameClock';

export class CarInteriorLightingManager {
    constructor(
        private headlightsLight: THREE.SpotLight | undefined,
        private domeLightSource: THREE.SpotLight | undefined,
        private domeLightFixtureMesh: THREE.Mesh | null,
        private domeSwitchMesh: THREE.Mesh | null,
        private digitalClockMesh: THREE.Mesh | null,
        private instrumentClusterMat: THREE.MeshStandardMaterial | null,
        private centerDisplayMat: THREE.MeshStandardMaterial | null,
        private hemisphereLight: THREE.HemisphereLight | undefined,
        private ambientLight: THREE.AmbientLight | undefined,
        private overheadLight: THREE.DirectionalLight | undefined,
        private leftWindowLight: THREE.PointLight | undefined,
        private rightWindowLight: THREE.PointLight | undefined,
        private interiorBounceLight: THREE.PointLight | undefined,
        private windshieldGlassMesh: THREE.Mesh | null,
        private rearGlassMesh: THREE.Mesh | null,
        private sunLight?: THREE.DirectionalLight,
        private dashLight?: THREE.PointLight,
        private clinical: boolean = false,
    ) {}

    private isDomeLightOn: boolean = false;
    /** 0 = sun up, 1 = full night; derived from real sun altitude. */
    private sunNightFactor: number = 0;
    private sunAzimuth = 0;
    private sunAltitude = 0;
    /** Car compass heading (radians): the scene is the car's frame, so the sun is placed relative to it. */
    private carHeadingRad = 0;
    /** -1…1 lateral sun position in the car's frame; drives the window-fill split. */
    private sunSide = 0;
    private headlightsOn = false;
    /** 0-1 rain intensity: overcast skies dim and diffuse the daylight. */
    private weatherIntensity: number = 0;
    /** Sun intensity before weather attenuation (set with the sun state). */
    private sunBaseIntensity: number = 0;
    /** Pano IBL level before the night ramp; 1 until the first sun state arrives. */
    private dayIbl = 1;
    /** Disables the ambient breathing modulation. */
    private reducedMotion: boolean = false;
    private emitterGlows: CabinGlowSprite[] = [];
    private auxDisplayMats: THREE.MeshStandardMaterial[] = [];
    private headlinerMat: THREE.MeshStandardMaterial | null = null;
    private lastNightIntensity: number = 0;
    /** Clear-sky sun / sky colours from the last sun state; rain greys them in `applySkyColors`. */
    private readonly sunClearColor = new THREE.Color(0xfff4e6);
    private readonly skyClearColor = new THREE.Color(0xfff5e0);
    private hasSkyColors = false;

    // Sun colour ramp: warm at the horizon (golden hour) → neutral at midday.
    private static readonly SUN_WARM = new THREE.Color(0xffab5e);
    private static readonly SUN_NEUTRAL = new THREE.Color(0xfff4e6);
    // Ambient sky tint: cool blue at night, golden at the horizon, warm-neutral midday.
    private static readonly SKY_NIGHT = new THREE.Color(0x3a4a72);
    private static readonly SKY_GOLDEN = new THREE.Color(0xffc78f);
    private static readonly SKY_DAY = new THREE.Color(0xfff5e0);

    public rebindCabin(opts: {
        domeLightFixtureMesh: THREE.Mesh | null;
        domeSwitchMesh: THREE.Mesh | null;
        digitalClockMesh: THREE.Mesh | null;
        instrumentClusterMat: THREE.MeshStandardMaterial | null;
        centerDisplayMat: THREE.MeshStandardMaterial | null;
        auxDisplayMats?: THREE.MeshStandardMaterial[];
        headlinerMat?: THREE.MeshStandardMaterial | null;
        dashboardMaterial?: THREE.MeshStandardMaterial;
        leatherMaterial?: THREE.MeshStandardMaterial;
        frameMaterial?: THREE.MeshStandardMaterial;
        windshieldGlassMesh?: THREE.Mesh | null;
        rearGlassMesh?: THREE.Mesh | null;
        clinical?: boolean;
        emitterGlows?: CabinGlowSprite[];
        dashLightColor?: number;
    }): void {
        this.domeLightFixtureMesh = opts.domeLightFixtureMesh;
        this.domeSwitchMesh = opts.domeSwitchMesh;
        this.digitalClockMesh = opts.digitalClockMesh;
        this.instrumentClusterMat = opts.instrumentClusterMat;
        this.centerDisplayMat = opts.centerDisplayMat;
        if (opts.auxDisplayMats !== undefined) this.auxDisplayMats = opts.auxDisplayMats;
        if (opts.headlinerMat !== undefined) this.headlinerMat = opts.headlinerMat;
        if (opts.windshieldGlassMesh !== undefined) this.windshieldGlassMesh = opts.windshieldGlassMesh;
        if (opts.rearGlassMesh !== undefined) this.rearGlassMesh = opts.rearGlassMesh;
        if (opts.clinical !== undefined) this.clinical = opts.clinical;
        if (opts.emitterGlows) this.emitterGlows = opts.emitterGlows;
        if (opts.dashLightColor !== undefined && this.dashLight) {
            this.dashLight.color.setHex(opts.dashLightColor);
        }
    }

    public setEmitterGlows(glows: CabinGlowSprite[]): void {
        this.emitterGlows = glows;
    }

    public setAuxDisplayMats(mats: THREE.MeshStandardMaterial[]): void {
        this.auxDisplayMats = mats;
    }

    public setHeadlinerMat(mat: THREE.MeshStandardMaterial | null): void {
        this.headlinerMat = mat;
    }

    /** Re-parent cabin-space lights after `interiorGroup.clear()` on vehicle swap. */
    public attachCabinLights(interiorGroup: THREE.Group): void {
        const add = (obj: THREE.Object3D | undefined) => {
            if (obj && obj.parent !== interiorGroup) interiorGroup.add(obj);
        };
        add(this.dashLight);
        add(this.domeLightSource);
        if (this.domeLightSource) add(this.domeLightSource.target);
        add(this.headlightsLight);
        if (this.headlightsLight) add(this.headlightsLight.target);
        add(this.interiorBounceLight);
        add(this.overheadLight);
        add(this.leftWindowLight);
        add(this.rightWindowLight);
    }

    /**
     * Drive the sun directional light and ambient tint from the real sun.
     * @param azimuth  - SunCalc azimuth in radians (0 = south, positive west)
     * @param altitude - SunCalc altitude in radians (0 = horizon)
     */
    public setSunState(azimuth: number, altitude: number): void {
        this.sunNightFactor = sunNightFactorFromAltitude(altitude);
        this.sunAzimuth = azimuth;
        this.sunAltitude = altitude;

        this.placeSun();

        const strength = sunStrengthFromAltitude(altitude);
        this.dayIbl = dayIblLevel(strength);
        if (this.sunLight) {
            this.sunBaseIntensity = sunBaseIntensityFromStrength(strength);
        }
        this.sunClearColor
            .copy(CarInteriorLightingManager.SUN_WARM)
            .lerp(CarInteriorLightingManager.SUN_NEUTRAL, strength);

        this.skyClearColor
            .copy(CarInteriorLightingManager.SKY_DAY)
            .lerp(CarInteriorLightingManager.SKY_GOLDEN, goldenHourFactor(altitude))
            .lerp(CarInteriorLightingManager.SKY_NIGHT, this.sunNightFactor);
        this.hasSkyColors = true;
        this.applySkyColors();
    }

    /**
     * Write the sun / sky tints, greyed by the current rain (`overcastTint`).
     * Runs on sun state and on weather changes; until the first sun state the
     * rig keeps the colours LightingBuilder gave it.
     */
    private applySkyColors(): void {
        if (!this.hasSkyColors) return;
        const rain = this.weatherIntensity;
        const tinted = (c: THREE.Color, out: THREE.Color) => {
            const [r, g, b] = overcastTint([c.r, c.g, c.b], rain);
            out.setRGB(r, g, b);
        };
        if (this.sunLight) tinted(this.sunClearColor, this.sunLight.color);
        const sky = new THREE.Color();
        tinted(this.skyClearColor, sky);
        this.hemisphereLight?.color.copy(sky);
        this.overheadLight?.color.copy(sky);
        this.leftWindowLight?.color.copy(sky);
        this.rightWindowLight?.color.copy(sky);
    }

    /**
     * Car compass heading (degrees). The cabin scene never yaws with the car,
     * so the sun light is re-placed at its bearing relative to the car's nose.
     */
    public setCarHeading(carHeading: number): void {
        const rad = THREE.MathUtils.degToRad(carHeading);
        if (rad === this.carHeadingRad) return;
        this.carHeadingRad = rad;
        this.placeSun();
    }

    private placeSun(): void {
        // SunCalc azimuth is from south (positive west); +π makes it a compass
        // bearing, and subtracting the car heading makes it car-relative
        // (`carSpatialModel.carRelativeBearing`). Bearing b maps to (sin b, ·, −cos b).
        const bearing = this.sunAzimuth + Math.PI - this.carHeadingRad;
        this.sunSide = sunSideFromBearing(bearing, this.sunAltitude);
        if (!this.sunLight) return;
        const cosAlt = Math.cos(this.sunAltitude);
        const sinAlt = Math.sin(this.sunAltitude);
        this.sunLight.position.set(
            Math.sin(bearing) * cosAlt * 20,
            sinAlt * 20,
            -Math.cos(bearing) * cosAlt * 20
        );
        this.sunLight.target.position.set(0, 0, 0);
    }

    /** Night factor (0-1) derived from the last reported sun altitude. */
    public getSunNightFactor(): number {
        return this.sunNightFactor;
    }

    public getEffectiveNight(nightIntensity: number = this.lastNightIntensity): number {
        return Math.max(nightIntensity, this.sunNightFactor);
    }

    public getIblIntensity(nightIntensity?: number): number {
        return iblIntensityFromNight(this.getEffectiveNight(nightIntensity), this.dayIbl, this.clinical);
    }

    /** Colour of the sky in the pano IBL. Until the first sun state the pano is taken at face value. */
    public getSkyGrade(nightIntensity?: number): SkyGrade {
        return skyGrade({
            sunAltitude: this.hasSkyColors ? this.sunAltitude : Math.PI / 2,
            effectiveNight: this.getEffectiveNight(nightIntensity),
            rain: this.weatherIntensity,
        });
    }

    /** 0-1 rain intensity; dims the sun and diffuses window light. */
    public setWeatherIntensity(rain: number): void {
        const next = Math.max(0, Math.min(1, rain));
        if (next === this.weatherIntensity) return;
        this.weatherIntensity = next;
        this.applySkyColors();
    }

    public getWeatherIntensity(): number {
        return this.weatherIntensity;
    }

    public setReducedMotion(reduced: boolean): void {
        this.reducedMotion = reduced;
    }

    // Headlight state is tracked explicitly: the spot's intensity is lerped
    // every frame, so reading it back as "on" lags (and never hits 0 exactly).
    public toggleHeadlights(): void {
        this.setHeadlights(!this.headlightsOn);
    }

    public getHeadlightsState(): boolean {
        return this.headlightsLight ? this.headlightsOn : false;
    }

    public setHeadlights(on: boolean): void {
        this.headlightsOn = on;
        if (this.headlightsLight) {
            // Snap to the current ramp target (not a flat night value) so
            // switching the lamps on by day does not flash the hood.
            this.headlightsLight.intensity = headlightsSpotIntensity(on, this.getEffectiveNight());
        }
    }

    public toggleDomeLight(): boolean {
        this.isDomeLightOn = !this.isDomeLightOn;
        return this.isDomeLightOn;
    }

    public getDomeLightState(): boolean {
        return this.isDomeLightOn;
    }

    public setDomeLight(on: boolean): void {
        this.isDomeLightOn = on;
    }

    public setInteriorLighting(headlightsOn: boolean, nightIntensity: number, domeLightOn: boolean): void {
        this.lastNightIntensity = nightIntensity;
        const effectiveNight = this.getEffectiveNight(nightIntensity);
        const rain = this.weatherIntensity;
        const breathe = this.reducedMotion
            ? 0
            : Math.sin(frameNow() * 0.0006) * 0.02;

        const rampIn = {
            effectiveNight,
            rain,
            headlightsOn,
            domeLightOn,
            clinical: this.clinical,
            sunSide: this.sunSide,
        };
        const fill = cabinFillTargets(rampIn);
        const emit = cabinEmitterTargets(rampIn);

        if (this.sunLight) {
            const sunTarget = sunIntensityUnderWeather(this.sunBaseIntensity, rain, effectiveNight);
            this.sunLight.intensity += (sunTarget - this.sunLight.intensity) * 0.05;
        }
        this.lerpIntensity(this.hemisphereLight, fill.hemi * (1 + breathe));
        this.lerpIntensity(this.ambientLight, fill.ambient * (1 + breathe));
        this.lerpIntensity(this.overheadLight, fill.overhead);
        this.lerpIntensity(this.leftWindowLight, fill.leftWindow);
        this.lerpIntensity(this.rightWindowLight, fill.rightWindow);
        this.lerpIntensity(this.interiorBounceLight, fill.bounce);
        this.lerpIntensity(this.dashLight, fill.dash);
        this.lerpIntensity(this.domeLightSource, fill.dome * (1 + breathe));
        this.lerpIntensity(this.headlightsLight, fill.headlights);

        setCabinGlowState(effectiveNight, headlightsOn, breathe);

        this.lerpEmissive(this.instrumentClusterMat, emit.cluster);
        this.lerpEmissive(this.centerDisplayMat, emit.centerDisplay);
        for (const mat of this.auxDisplayMats) {
            this.lerpEmissive(mat, emit.centerDisplay);
        }

        this.lerpEmissive(this.headlinerMat, headlinerBounceLevel(rampIn));

        if (this.domeLightFixtureMesh) {
            this.lerpEmissive(
                this.domeLightFixtureMesh.material as THREE.MeshStandardMaterial,
                emit.domeFixture,
            );
        }
        if (this.domeSwitchMesh) {
            const swMat = this.domeSwitchMesh.material as THREE.MeshStandardMaterial;
            swMat.emissiveIntensity = emit.domeSwitch;
        }
        if (this.digitalClockMesh) {
            this.lerpEmissive(
                this.digitalClockMesh.material as THREE.MeshStandardMaterial,
                emit.clock,
            );
        }

        const t = frameNow() * 0.001;
        const haloLevels = {
            dial: dialHaloLevel(rampIn),
            strip: stripGlowLevel(rampIn),
            edge: edgeWashLevel(rampIn),
            dome: domeGlowLevel(rampIn),
        };
        for (const glow of this.emitterGlows) {
            setCabinGlowLevel(glow, haloLevels[glow.kind], t, this.reducedMotion);
        }
    }

    public updateWindowTint(val: number): void {
        const clamped = Math.max(0, Math.min(1, val));
        const darkness = 0.1 + clamped * 0.7;
        const opacity = 0.08 + clamped * 0.62;

        if (this.windshieldGlassMesh?.material) {
            const mat = this.windshieldGlassMesh.material as THREE.MeshPhysicalMaterial;
            mat.color.set(new THREE.Color('#eef5f8')).multiplyScalar(1 - darkness * 0.5);
            mat.opacity = opacity;
        }
        if (this.rearGlassMesh?.material) {
            const mat = this.rearGlassMesh.material as THREE.MeshPhysicalMaterial;
            mat.color.set(new THREE.Color('#6a9aae')).multiplyScalar(1 - darkness * 0.5);
            mat.opacity = opacity;
        }
    }

    private lerpIntensity(
        light: { intensity: number } | undefined,
        target: number,
        rate = 0.05,
    ): void {
        if (!light) return;
        light.intensity += (target - light.intensity) * rate;
    }

    private lerpEmissive(
        mat: THREE.MeshStandardMaterial | null | undefined,
        target: number,
    ): void {
        if (!mat) return;
        mat.emissiveIntensity += (target - mat.emissiveIntensity) * 0.08;
    }
}
