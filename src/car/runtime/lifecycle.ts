import { CarInterior } from '../CarInterior';
import { panoramaPovFromCabin } from '../../config/carSpatialModel';
import { RearviewMirror } from '../RearviewMirror';
import { SelectivePostProcessing } from '../SelectivePostProcessing';
import { ConvertibleMode, LimoAtmosphere, ScienceLabAtmosphere } from '../variants';
import { DEFAULT_VEHICLE, vehicleManager, type VehicleType } from '../VehicleManager';
import { applyGearFromMesh, applyWiperStalk } from './cabinControls';
import { notifyCabinFrameRendered } from './frameCapture';
import { publishCabinOverlaySource } from '../../renderer';
import { getState, setState, type CarModeState } from './state';
import { cabinHeadOffsetStore } from '../../state';
import type { CabinRendererHandle } from '../interior/createCabinRenderer';
import { frameNow } from '../../xr/frameClock';

/**
 * Construction, per-frame update and teardown of the car cabin.
 *
 * This is the only module that builds the subsystems or clears the singleton;
 * everything else in `runtime/` reads them through `getState()`.
 */

let lastTimestamp = 0;

/**
 * Initialize car mode on a container element.
 * Sets up the Three.js car interior overlay, rearview mirror, and post-processing pipeline.
 *
 * @param container - The DOM element to mount the car interior overlay onto
 * @param initialVehicle - Initial vehicle type (defaults to 'sedan')
 * @returns CarModeState object for managing the car view
 */
export function initCarMode(
    container: HTMLElement,
    initialVehicle: VehicleType = DEFAULT_VEHICLE,
    /** Street View's shared `GPUDevice` — see `createCabinRenderer.ts`. */
    sharedDevice?: GPUDevice,
    /** Pre-inited cabin renderer (awaited `init()` + WebGL fallback). */
    readyHandle?: CabinRendererHandle,
): CarModeState {
    // Create the car interior Three.js overlay
    const interior = new CarInterior(container, initialVehicle, sharedDevice, readyHandle);

    let mirror: RearviewMirror;
    try {
        // Create the rearview mirror (renders into the car interior scene)
        mirror = new RearviewMirror(interior.scene, interior.renderer);
    } catch (err) {
        interior.dispose();
        throw err;
    }
    const attachMirrors = () => {
        mirror.attachSideGlasses(interior.leftMirrorPlane, interior.rightMirrorPlane);
    };
    interior.onCabinSocketsChanged = attachMirrors;
    attachMirrors();

    // Create post-processing settings manager
    const postProcessing = new SelectivePostProcessing();

    // Create convertible mode (manages roof, wind effects, sport features)
    const convertibleMode = new ConvertibleMode(
        interior.scene,
        interior.interiorGroup,
        interior.roofGroup
    );

    // Set initial vehicle type
    convertibleMode.setVehicleType(initialVehicle);

    // Limousine/science-lab atmosphere — scene plugins layered onto the same
    // shared interiorGroup, same pattern as ConvertibleMode above.
    const limoAtmosphere = new LimoAtmosphere(interior.interiorGroup, initialVehicle);
    const labAtmosphere = new ScienceLabAtmosphere(interior.interiorGroup);
    labAtmosphere.setVehicleType(initialVehicle);

    const state: CarModeState = {
        interior,
        mirror,
        postProcessing,
        convertibleMode,
        limoAtmosphere,
        labAtmosphere,
        isActive: false,
        wipersEnabled: false,
        wiperSpeed: 1.0,
        currentVehicle: initialVehicle,
        wiperStalk: 'off',
        gear: 'D',
    };
    setState(state);

    interior.setLeverCallbacks({
        onWiperStalk: applyWiperStalk,
        onGear: applyGearFromMesh,
    });

    // Re-attach anything that lives outside the builder's own rebuild (mirror
    // planes, ConvertibleMode's sport trim, the limo/lab atmosphere plugins)
    // whenever the cabin is rebuilt for a vehicle switch — `interiorGroup.clear()`
    // only detaches these, it doesn't dispose them.
    const reattachCabinExtras = () => {
        attachMirrors();
        const live = getState();
        live?.convertibleMode?.attachToCabin();
        live?.limoAtmosphere.attachToCabin();
        live?.labAtmosphere.attachToCabin();
    };
    interior.onCabinSocketsChanged = reattachCabinExtras;

    // Sync with vehicle manager
    vehicleManager.setVehicle(initialVehicle);

    // Listen for vehicle changes from manager
    vehicleManager.onChange((vehicle) => {
        const live = getState();
        if (!live) return;
        live.interior.setVehicleType(vehicle);
        live.convertibleMode?.setVehicleType(vehicle);
        live.limoAtmosphere.setVehicleType(vehicle);
        live.labAtmosphere.setVehicleType(vehicle);
        live.currentVehicle = vehicle;
    });

    return state;
}

/**
 * Toggle car mode on/off.
 * When enabled, the car interior overlay renders on top of the Street View.
 * When disabled, only the standard Street View is visible.
 *
 * @param enabled - Whether to enable or disable car mode
 */
export function toggleCarMode(enabled: boolean): void {
    const state = getState();
    if (!state) return;

    state.isActive = enabled;

    // One-frame compositor: while car mode is on, hand the cabin texture to the
    // Street View renderer so it draws the cabin into the frame it presents
    // (`renderer/cabinComposite.ts`). Retract on toggle-off, or the renderer
    // would keep compositing a cabin nobody is updating. Null on the
    // `?cabin=webgl` hatch, which keeps the CSS overlay below.
    const overlaySource = enabled
        ? state.interior.rendererDelegate.getCabinOverlaySource() ?? null
        : null;
    publishCabinOverlaySource(overlaySource);

    // Show/hide the Three.js canvas. `visibility` is also what CabinFrameTarget
    // toggles while it owns the frame, so a composited cabin stays hidden here
    // and only the compositor draws it.
    if (state.interior.canvas) {
        const c = state.interior.canvas;
        const composited = enabled && state.interior.rendererDelegate.isCompositedIntoRoadFrame();
        c.style.cssText = `
            position: absolute;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            z-index: 50;
            pointer-events: none;
            display: ${enabled ? 'block' : 'none'};
            visibility: ${enabled && !composited ? 'visible' : 'hidden'};
        `;
    }
}

/**
 * Update and render car mode elements each frame.
 * Should be called within the existing animation loop.
 *
 * @param carHeading - Car compass heading in degrees. Re-aims world-anchored
 *   lighting only; no cabin transform rotates with it (`carSpatialModel.ts`).
 * @param headYaw - Car-local head yaw in radians (+ = look left)
 * @param headPitch - Car-local head pitch in radians (+ = look up)
 * @param carSpeed - Current car speed for wind effects in convertible mode (km/h)
 */
export function updateCarMode(carHeading: number, headYaw: number, headPitch: number, carSpeed: number = 0, nightIntensity: number = 0, headlightsOn: boolean = false, domeLightOn: boolean = false): void {
    const state = getState();
    if (!state || !state.isActive) return;

    const now = frameNow();
    const deltaTime = (now - lastTimestamp) / 1000;
    lastTimestamp = now;

    // Update interior animations (roof, wipers, ambient particles, etc.)
    state.interior.update(deltaTime, carSpeed);

    // Update convertible mode (wind particles, etc.)
    if (state.convertibleMode) {
        state.convertibleMode.update(deltaTime, carSpeed);
    }

    // Update limo/lab atmosphere (mood lighting, equipment fans, etc.).
    state.limoAtmosphere.update(deltaTime, state.interior.reducedMotion);
    state.labAtmosphere.update(deltaTime, state.interior.reducedMotion);

    // The car rig never rotates: carHeading only re-aims world-anchored
    // lighting, and the camera (under the head pivot) takes the car-local head
    // pose. Never feed a world heading to the camera — it is parented to the
    // rig, so that counts carHeading twice.
    state.interior.setCarHeading(carHeading);
    state.interior.setHeadOrientation(headYaw, headPitch);
    state.interior.setHeadOffset(cabinHeadOffsetStore.get());

    // Re-register any bound rear sample against the *car body* heading — the
    // mirror lives in car-body space, so the head's view heading must not move
    // it (that was the epic #171 spatial bug).
    state.mirror.update(carHeading, true); // skipFrame = true for performance

    const view = panoramaPovFromCabin(carHeading, headYaw, headPitch);
    state.interior.updateVanityMirror(view.heading, view.pitch);

    // Update interior lighting based on headlights, night intensity, and dome light
    state.interior.setInteriorLighting(headlightsOn, nightIntensity, domeLightOn);
    // The variant plugins bring their own lamps, and the mirror glass is unlit;
    // both follow the same night as the rig.
    const effectiveNight = state.interior.getEffectiveNight();
    state.mirror.setNightFactor(effectiveNight);
    state.limoAtmosphere.setNightFactor(effectiveNight);
    state.labAtmosphere.setNightFactor(effectiveNight);

    // Render the car interior
    state.interior.render();

    // Publish the one moment the cabin's drawing buffer is readable, so cinema
    // can latch it for the composite clip (see runtime/frameCapture.ts).
    notifyCabinFrameRendered();
}

/**
 * Dispose of all car mode resources.
 */
export function disposeCarMode(): void {
    const state = getState();
    if (!state) return;

    // Before anything is torn down: the renderer must stop reading a texture
    // whose owner is about to be disposed.
    publishCabinOverlaySource(null);

    state.convertibleMode?.dispose();
    state.limoAtmosphere.dispose();
    state.labAtmosphere.dispose();
    state.interior.dispose();
    state.mirror.dispose();
    state.postProcessing.dispose();
    setState(null);
}
