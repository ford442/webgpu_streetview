import * as THREE from 'three';
import { type VehicleType, type VehicleConfig, getVehicleConfig } from './VehicleManager';
import { type FrustumCuller, type VehicleLODConfig, detectGPUProfile } from './interior/performance';
import { type PanoLocationInfo } from '../services/maps/panoLocation';
import { type CarInteriorAnimator } from './interior/CarInteriorAnimator';
import { type CarInteriorRenderer } from './interior/CarInteriorRenderer';
import { type CarInteriorLightingManager } from './interior/CarInteriorLightingManager';
import { isShown, type InteractionHelper } from './interior/InteractionHelper';
import { type GeometryFactory } from './interior/GeometryFactory';
import { type LODManager } from './interior/LODManager';
import type { PostProcessingManager } from './interior/PostProcessingManager';
import { type DustMoteSystem } from './interior/DustMoteSystem';
import { type WindowWeatherOverlay } from './interior/WindowWeatherOverlay';
import { type InteriorMicroInteractions } from './interior/InteriorMicroInteractions';
import { type CabinLeverCallbacks } from './interior/CarInteriorDetailProps';
import {
    GEAR_POSITIONS,
    SHIFTER_KNOB_MESH,
    WIPER_STALK_MESH,
    WIPER_STALK_POSITIONS,
    type GearPosition,
    type WiperStalkPosition,
} from './interior/CabinControls';
import { type VanityMirror } from './interior/VanityMirror';
import { type CenterDisplay } from './interior/CenterDisplay';
import { type SunShafts } from './interior/SunShafts';
import { type PanoEnvironment } from './interior/PanoEnvironment';
import { type PerformanceProfiler } from './interior/PerformanceProfiler';
import { type LocationPanel } from './interior/LocationPanel';
import type { GaugeRig } from './interior/CarInteriorGauges';
import type { DigitalClock } from './interior/DigitalClock';
import {
    rebuildCarInteriorForVehicle,
    type CarInteriorAssemblyHost,
} from './interior/CarInteriorAssembly';
import { bootstrapCarInterior } from './interior/CarInteriorBootstrap';
import { disposeCarInteriorResources } from './interior/CarInteriorDispose';
import { applyDriverSeatOffset } from './seatPosition';
import type { CabinRenderer, CabinRendererHandle } from './interior/createCabinRenderer';
import { ROOF_CLOSED_Y, ROOF_OPEN_Y, type HeadOffset } from '../config/carSpatialModel';
import type { RouteGuidance } from '../services/routing/guidanceFormat';

/**
 * CarInterior - Manages the 3D car interior shell, materials, and roof animation.
 */
export class CarInterior implements CarInteriorAssemblyHost {
    public scene!: THREE.Scene;
    public camera!: THREE.PerspectiveCamera;
    public renderer!: CabinRenderer;
    public canvas!: HTMLCanvasElement;
    public interiorGroup!: THREE.Group;
    public roofGroup!: THREE.Group;
    /** Driver eye point under the car rig; the camera's parent (`cabinRig.ts`). */
    public headPivot!: THREE.Group;
    public steeringWheelGroup!: THREE.Group;
    public wiperLeft!: THREE.Group;
    public wiperRight!: THREE.Group;
    public speedometerNeedle!: THREE.Mesh;
    public tachometerNeedle!: THREE.Mesh;
    public gaugeRig: GaugeRig | null = null;
    public headlightsLight!: THREE.SpotLight;
    public domeLightSource!: THREE.SpotLight;
    public domeLightFixtureMesh!: THREE.Mesh;
    public domeSwitchMesh!: THREE.Mesh;
    public interiorBounceLight!: THREE.PointLight;
    public sunLight!: THREE.DirectionalLight;
    public panoEnvironment!: PanoEnvironment;
    public ambientLight!: THREE.AmbientLight;
    public hemisphereLight!: THREE.HemisphereLight;
    public overheadLight!: THREE.DirectionalLight;
    public leftWindowLight: THREE.PointLight | undefined;
    public rightWindowLight: THREE.PointLight | undefined;
    public instrumentClusterMat!: THREE.MeshStandardMaterial;
    public centerDisplayMat!: THREE.MeshStandardMaterial;
    public auxDisplayMats: THREE.MeshStandardMaterial[] = [];
    public headlinerMat: THREE.MeshStandardMaterial | null = null;
    public windshieldGlassMesh!: THREE.Mesh;
    public rearGlassMesh!: THREE.Mesh;
    public leftMirrorPlane?: THREE.Mesh;
    public rightMirrorPlane?: THREE.Mesh;
    public onCabinSocketsChanged?: () => void;
    public digitalClockMesh: THREE.Mesh | null = null;
    public digitalClock: DigitalClock | null = null;
    public locationPanel: LocationPanel | null = null;
    public lastLocationInfo: PanoLocationInfo | null = null;
    public lastElevation = '';
    public lastWeather = '';
    public lastCompassHeading = 0;
    public lastRouteGuidance: RouteGuidance | null = null;
    public centerDisplay: CenterDisplay | null = null;
    public lastMediaInfo: { name: string; tags: string; playing: boolean } = { name: '', tags: '', playing: false };
    public sunShafts: SunShafts | null = null;
    public lastSunAzimuth = 0;
    public lastSunAltitude = -1;
    public isRoofOpen = false;
    public roofTargetY = 0;
    public animationId = 0;
    public interaction!: InteractionHelper;
    public reducedMotion!: boolean;
    public geometryFactory!: GeometryFactory;
    public lodManager!: LODManager;
    public postProcessing?: PostProcessingManager;
    public dustMoteSystem?: DustMoteSystem;
    public windowWeatherOverlay?: WindowWeatherOverlay;
    public microInteractions!: InteriorMicroInteractions;
    public leverCallbacks: CabinLeverCallbacks = {};
    public cupLiquidMaterial?: THREE.Material & { uniforms: import('../shaders/cupLiquid').CupLiquidUniforms };
    public vanityMirror?: VanityMirror;
    public vanityMirrorMesh?: THREE.Mesh;
    public postProcessingEnabled = false;
    public profiler?: PerformanceProfiler;
    public vehicleType!: VehicleType;
    public vehicleConfig!: VehicleConfig;
    public dashboardMaterial!: THREE.MeshStandardMaterial;
    public leatherMaterial!: THREE.MeshStandardMaterial;
    public metalMaterial!: THREE.MeshStandardMaterial;
    public frameMaterial!: THREE.MeshStandardMaterial;
    public glassMaterial!: THREE.MeshStandardMaterial;
    public mirrorMaterial!: THREE.MeshStandardMaterial;
    public accentMaterial!: THREE.MeshStandardMaterial;
    public chromeMaterial?: THREE.MeshStandardMaterial;
    public lodUpdateFn?: () => void;
    public frustumCuller!: FrustumCuller;
    public lodConfig!: VehicleLODConfig;
    public detailMeshes: THREE.Mesh[] = [];
    public quality: 'high' | 'medium' | 'low' = 'high';
    public gpuProfile = detectGPUProfile();
    public animator!: CarInteriorAnimator;
    public rendererDelegate!: CarInteriorRenderer;
    public lightingManager!: CarInteriorLightingManager;
  public seatOffset = 0;
    /** Compass heading of the car (degrees) — for world-anchored lighting only. */
    public carHeading = 0;
    private resizeObserver: ResizeObserver | null = null;

    constructor(
        container: HTMLElement,
        vehicleType: VehicleType = 'sedan',
        sharedDevice?: GPUDevice,
        readyHandle?: CabinRendererHandle,
    ) {
        this.vehicleType = vehicleType;
        this.vehicleConfig = getVehicleConfig(vehicleType);
        this.roofTargetY = this.vehicleConfig.hasRoof ? ROOF_CLOSED_Y : ROOF_OPEN_Y;
        this.isRoofOpen = !this.vehicleConfig.hasRoof;

        const boot = bootstrapCarInterior(
            container,
            vehicleType,
            this,
            () => this.applySeatPosition(),
            sharedDevice,
            readyHandle,
        );

        this.scene = boot.scene;
        this.camera = boot.camera;
        this.renderer = boot.renderer;
        this.canvas = boot.canvas;
        this.interiorGroup = boot.interiorGroup;
        this.roofGroup = boot.roofGroup;
        this.headPivot = boot.headPivot;
        this.frustumCuller = boot.frustumCuller;
        this.lodConfig = boot.lodConfig;
        this.reducedMotion = boot.reducedMotion;
        this.interaction = boot.interaction;
        this.geometryFactory = boot.geometryFactory;
        this.lodManager = boot.lodManager;
        this.postProcessing = boot.postProcessing;
        this.dustMoteSystem = boot.dustMoteSystem;
        this.microInteractions = boot.microInteractions;
        this.profiler = boot.profiler;
        this.hemisphereLight = boot.hemisphereLight;
        this.ambientLight = boot.ambientLight;
        this.overheadLight = boot.overheadLight;
        this.leftWindowLight = boot.leftWindowLight;
        this.rightWindowLight = boot.rightWindowLight;
        this.headlightsLight = boot.headlightsLight;
        this.interiorBounceLight = boot.interiorBounceLight;
        this.domeLightSource = boot.domeLightSource;
        this.sunLight = boot.sunLight;
        this.panoEnvironment = boot.panoEnvironment;
        this.animator = boot.animator;
        this.rendererDelegate = boot.rendererDelegate;
        this.lightingManager = boot.lightingManager;
        this.gpuProfile = boot.gpuProfile;
        this.quality = boot.quality;
        this.postProcessingEnabled = boot.postProcessingEnabled;

        // The cabin camera's aspect feeds the panorama-matched FOV, so it has to
        // follow the container (it used to keep its first-mount aspect forever).
        if (typeof ResizeObserver !== 'undefined') {
            this.resizeObserver = new ResizeObserver(() => {
                this.rendererDelegate.resize(container.clientWidth, container.clientHeight);
            });
            this.resizeObserver.observe(container);
        }
    }

    public setEnvironmentFromPano(equirect: HTMLCanvasElement, centerHeading: number): void {
        // Grade first, so the new pano is filtered once.
        this.syncPanoLight();
        this.panoEnvironment.setFromEquirect(equirect, centerHeading);
    }

    /** Give the pano IBL the level and colour of the current sun, night and rain. */
    private syncPanoLight(nightIntensity?: number): void {
        this.panoEnvironment.setIntensity(this.lightingManager.getIblIntensity(nightIntensity));
        this.panoEnvironment.setSkyGrade(this.lightingManager.getSkyGrade(nightIntensity));
    }

    public setSunPosition(azimuth: number, altitude: number): void {
        this.lightingManager.setSunState(azimuth, altitude);
        // Effective night (max of preset + sun), the same factor the cluster and
        // setInteriorLighting use — sun-only here dropped the screens to day
        // glow on every hop under a Night preset.
        const night = this.lightingManager.getEffectiveNight();
        this.syncPanoLight();
        this.locationPanel?.setNightGlow(night);
        this.centerDisplay?.setNightGlow(night);
        this.lastSunAzimuth = azimuth;
        this.lastSunAltitude = altitude;
        const sunVisibility = Math.max(0, Math.min(1, altitude / 0.35));
        this.animator?.setAmbientState({ sunVisibility });
        this.animator?.setNightFactor(this.lightingManager.getEffectiveNight());
    }

    public setLocationInfo(info: PanoLocationInfo | null): void {
        this.lastLocationInfo = info;
        this.locationPanel?.setLocation(info);
        this.centerDisplay?.setLocation(info);
        this.digitalClock?.setLocation(info);
    }

    public setElevation(text: string): void {
        this.lastElevation = text;
        this.locationPanel?.setElevation(text);
        this.centerDisplay?.setElevation(text);
    }

    public setWeather(text: string): void {
        this.lastWeather = text;
        this.centerDisplay?.setWeather(text);
    }

    public setRouteGuidance(guidance: RouteGuidance | null): void {
        this.lastRouteGuidance = guidance;
        this.centerDisplay?.setRouteGuidance(guidance);
    }

    public setCompassHeading(heading: number): void {
        this.lastCompassHeading = heading;
        this.locationPanel?.setHeading(heading);
        this.centerDisplay?.setHeading(heading);
    }

    public setVehicleType(vehicleType: VehicleType): void {
        rebuildCarInteriorForVehicle(this, vehicleType);
        this.animator?.setRoofTargetY(this.roofTargetY);
    }

    public toggleRoof(): void {
        this.isRoofOpen = !this.isRoofOpen;
        this.roofTargetY = this.isRoofOpen ? ROOF_OPEN_Y : ROOF_CLOSED_Y;
        this.animator?.setRoofTargetY(this.roofTargetY);
    }

    public update(deltaTime: number, carSpeedKmh = 0): void {
        this.animator.update(deltaTime, carSpeedKmh);
        this.centerDisplay?.update(deltaTime);
        this.digitalClock?.update();
        if (this.sunShafts) {
            this.sunShafts.update(
                deltaTime,
                this.lastSunAzimuth,
                this.lastSunAltitude,
                THREE.MathUtils.degToRad(this.carHeading),
                this.lightingManager?.getWeatherIntensity() ?? 0
            );
        }
    }

    /**
     * The car's compass heading (degrees). Moves no cabin geometry — the car rig
     * is the scene's frame — only re-aims the world-anchored lighting (sun,
     * pano IBL, sun shafts) relative to the car's nose.
     */
    public setCarHeading(carHeading: number): void {
        this.carHeading = carHeading;
        this.animator.setCarHeading(carHeading);
        this.lightingManager.setCarHeading(carHeading);
        this.panoEnvironment.setCarHeading(carHeading);
    }

    /** Car-local head pose (radians; +yaw = left, +pitch = up). */
    public setHeadOrientation(headYaw: number, headPitch: number): void {
        this.animator.setHeadOrientation(headYaw, headPitch);
    }

    /** A headset's lean within the head pivot (#331, metres, car frame); zero otherwise. */
    public setHeadOffset(offset: HeadOffset): void {
        this.animator.setHeadOffset(offset);
    }

    public setSteeringAngle(angle: number): void {
        this.animator.setSteeringAngle(angle);
    }

    public setWipersActive(active: boolean): void {
        this.animator.setWipersActive(active);
    }

    public setWiperSpeed(speed: number): void {
        this.animator.setWiperSpeed(speed);
    }

    public setWiperIntermittent(intermittent: boolean): void {
        this.animator.setWiperIntermittent(intermittent);
    }

    public setLeverCallbacks(callbacks: CabinLeverCallbacks): void {
        this.leverCallbacks = callbacks;
    }

    public syncWiperStalkMesh(position: WiperStalkPosition): void {
        this.microInteractions.setLeverIndexByName(
            WIPER_STALK_MESH,
            WIPER_STALK_POSITIONS.indexOf(position)
        );
    }

    public syncShifterMesh(gear: GearPosition): void {
        this.microInteractions.setLeverIndexByName(
            SHIFTER_KNOB_MESH,
            GEAR_POSITIONS.indexOf(gear)
        );
    }

    public updateWindowTint(val: number): void {
        this.lightingManager.updateWindowTint(val);
    }

    public setGaugeValues(speed: number, rpm: number): void {
        this.animator.setGaugeValues(speed, rpm);
    }

    public toggleHeadlights(): void {
        this.lightingManager.toggleHeadlights();
    }

    public getHeadlightsState(): boolean {
        return this.lightingManager.getHeadlightsState();
    }

    public setHeadlights(on: boolean): void {
        this.lightingManager.setHeadlights(on);
    }

    public toggleDomeLight(): boolean {
        return this.lightingManager.toggleDomeLight();
    }

    public getDomeLightState(): boolean {
        return this.lightingManager.getDomeLightState();
    }

    public setDomeLight(on: boolean): void {
        this.lightingManager.setDomeLight(on);
    }

    /** 0-1 night the cabin is lit for (preset or real sun, whichever is darker). */
    public getEffectiveNight(): number {
        return this.lightingManager.getEffectiveNight();
    }

    public setInteriorLighting(headlightsOn: boolean, nightIntensity: number, domeLightOn: boolean): void {
        this.lightingManager.setInteriorLighting(headlightsOn, nightIntensity, domeLightOn);
        const effectiveNight = this.lightingManager.getEffectiveNight(nightIntensity);
        // Preset/slider night must reach the screens too — setSunPosition only
        // fires on pano hops, so without this the infotainment + VFD panels
        // stay at day glow while the cluster goes night.
        this.locationPanel?.setNightGlow(effectiveNight);
        this.centerDisplay?.setNightGlow(effectiveNight);
        this.syncPanoLight(nightIntensity);
        this.vanityMirror?.setNightFactor(effectiveNight);
        this.animator?.setNightFactor(effectiveNight);
        this.animator?.setHeadlightsOn(headlightsOn);
    }

    public isDomeSwitchHit(clientX: number, clientY: number): boolean {
        // A raycast ignores visibility, so a switch on a hidden roof or cabin
        // would otherwise stay live.
        if (!this.domeSwitchMesh || !isShown(this.domeSwitchMesh)) return false;
        return this.interaction.hitTest(
            clientX, clientY, this.canvas.getBoundingClientRect(),
            this.camera, this.domeSwitchMesh, false
        );
    }

    public isSteeringWheelHit(clientX: number, clientY: number): boolean {
        if (!this.steeringWheelGroup) return false;
        const hitTarget = this.steeringWheelGroup.getObjectByName('SteeringWheelHit') ?? this.steeringWheelGroup;
        return this.interaction.hitTest(
            clientX, clientY, this.canvas.getBoundingClientRect(),
            this.camera, hitTarget, hitTarget === this.steeringWheelGroup,
        );
    }

    public setWeatherAmbient(opts: {
        rainIntensity: number;
        wind: number;
        fogDensity: number;
        snowIntensity?: number;
        sunAltitude?: number;
        lightShaftFactor?: number;
        convertibleOpen?: boolean;
    }): void {
        const rainNorm = opts.rainIntensity / 100;
        const windNorm = opts.wind / 100;
        const fogNorm = opts.fogDensity / 100;
        const snowNorm = (opts.snowIntensity ?? 0) / 100;
        const humidityNorm = Math.min(1, fogNorm * 0.55 + rainNorm * 0.25 + snowNorm * 0.35);
        const sunVisibility = opts.sunAltitude !== undefined
            ? Math.max(0, Math.min(1, opts.sunAltitude / 0.35))
            : 0.4;
        const lightShaftFactor = opts.lightShaftFactor ?? sunVisibility * (1 - fogNorm * 0.6);
        this.animator?.setAmbientState({
            rainNorm,
            windNorm,
            fogNorm,
            humidityNorm,
            sunVisibility,
            lightShaftFactor,
            convertibleOpen: opts.convertibleOpen ?? false,
        });
    }

    public setWeatherIntensity(rain: number): void {
        this.lightingManager?.setWeatherIntensity?.(rain);
        this.animator?.setAmbientState({ rainNorm: rain });
    }

    public triggerInteriorPress(meshName: string): boolean {
        return this.microInteractions.triggerPressByName(meshName);
    }

    public setVanityStreetViewCanvas(canvas: HTMLCanvasElement | null): void {
        this.vanityMirror?.setStreetViewCanvas(canvas);
    }

    public updateVanityMirror(viewHeading: number, headPitch: number): void {
        this.vanityMirror?.update(viewHeading, headPitch, true);
    }

    public setMediaInfo(name: string, tags: string, playing: boolean): void {
        this.lastMediaInfo = { name, tags, playing };
        this.centerDisplay?.setMedia(name, tags, playing);
    }

    public isCenterDisplayHit(clientX: number, clientY: number): boolean {
        return this.centerDisplay?.isHit?.(clientX, clientY) ?? false;
    }

    public cycleDisplayPage(): string | null {
        return this.centerDisplay?.cyclePage() ?? null;
    }

    public setInteriorEditMode(enabled: boolean): void {
        this.microInteractions.setInteriorEditMode(enabled);
    }

    public handleInteriorPointerDown(clientX: number, clientY: number, editMode: boolean): boolean {
        return this.microInteractions.handlePointerDown(
            clientX,
            clientY,
            this.canvas.getBoundingClientRect(),
            this.camera,
            this.interiorGroup,
            editMode
        );
    }

    public handleInteriorPointerMove(clientX: number, clientY: number): boolean {
        return this.microInteractions.handlePointerMove(clientX, clientY);
    }

    public handleInteriorPointerUp(): void {
        this.microInteractions.handlePointerUp();
    }

    /**
     * Press the dash control a ray meets (#331, a WebXR controller). The ray is
     * in the car frame relative to the driver's eye point — the `local`
     * reference space `xr/xrSession.ts` aligns with it — so it goes through the
     * head pivot, never through the (head-turned) camera.
     */
    public pressInteriorAlongRay(origin: THREE.Vector3, direction: THREE.Vector3): boolean {
        this.headPivot.updateWorldMatrix(true, false);
        const worldOrigin = this.headPivot.localToWorld(origin.clone());
        const worldDirection = direction.clone().transformDirection(this.headPivot.matrixWorld);
        return this.microInteractions.pressAlongRay(worldOrigin, worldDirection);
    }

    public setPostProcessingEnabled(enabled: boolean): void {
        this.postProcessingEnabled = enabled;
        this.rendererDelegate.setPostProcessingEnabled(enabled);
    }

    public setBloomStrength(strength: number): void {
        this.rendererDelegate.setBloomStrength(strength);
    }

    public setZoomFOV(zoom: number): void {
        this.rendererDelegate.setZoomFOV(zoom);
    }

    public applySeatPosition(): void {
        applyDriverSeatOffset(
            this.headPivot,
            this.vehicleConfig?.cameraPosition,
            this.seatOffset,
        );
    }

    public setSeatOffset(offset: number): void {
        this.seatOffset = offset;
        this.applySeatPosition();
    }

    public getPerformanceString(): string {
        return this.profiler?.format() ?? '';
    }

    public render(): void {
        this.rendererDelegate.render();
    }

    public dispose(): void {
        this.resizeObserver?.disconnect();
        this.resizeObserver = null;
        disposeCarInteriorResources(this);
    }
}
