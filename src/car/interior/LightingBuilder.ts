import * as THREE from 'three';
import { type VehicleConfig } from '../VehicleManager';
import { DASH_SPILL_COLOR } from './cabinLightingRamps';
import { DOME_LAMP } from './CabinDomeLamp';
import { type CabinRenderer } from './createCabinRenderer';
import { createCabinPmrem } from './cabinPmrem';
import { getCabinMaterialBackend } from './cabinMaterialBackend';
import { getCabinTslApi } from './cabinTslRegistry';

export interface InteriorLights {
  hemisphereLight: THREE.HemisphereLight;
  ambientLight: THREE.AmbientLight;
  overheadLight: THREE.DirectionalLight;
  leftWindowLight: THREE.PointLight | undefined;
  rightWindowLight: THREE.PointLight | undefined;
  headlightsLight: THREE.SpotLight;
  interiorBounceLight: THREE.PointLight;
  domeLightSource: THREE.SpotLight;
  dashLight: THREE.PointLight;
  sunLight: THREE.DirectionalLight;
}

/**
 * Window fills, mirrored in x: level with the door top, inboard of it. At (0.9, 1.05) they sat 4 cm off the door's soft-touch
 * insert (face x 0.94, top y 1.075) and burned a white spot into it by day.
 * No higher than this: from y 1.14 up they glint in the windshield above the dash.
 */
const WINDOW_FILL = { x: 0.7, y: 1.06, z: -0.1 } as const;

/**
 * Instrument spill: just right of the centreline at lap height, between the cluster and
 * the centre stack whose light it stands for. Three traps bound the position.
 * Inside the dash block (z -1.25…-0.75, y 0.6–1.0) it lights nothing it is
 * meant to. Up near the dash top / header it paints the headliner and mirrors
 * as a hard dot in the glass. And behind the wheel (it used to sit at
 * -0.25, 0.68, -0.34) it is ~10 cm off the lower rim and 41 cm off the dash:
 * the rim took over 10x the dash's light and was the brightest thing in the
 * night cabin, in front of the cluster it should be a dark shape against.
 * From here the dash face is 0.45 m away and the nearest rim edge ~0.3 m in
 * every vehicle, lit from the side (decay 2 turns anything closer into a hot ring).
 */
const DASH_SPILL_POSITION = { x: 0.08, y: 0.68, z: -0.3 } as const;

export interface InteriorLightingOptions {
  quality?: 'high' | 'medium' | 'low';
  /** How much of the roof is over the cabin (`sunAperture.roofShade`), read every frame. Omitted = an open car. */
  roofShade?: () => number;
  /** The rig's effective night (0-1), read every frame. Omitted = day. */
  effectiveNight?: () => number;
}

/**
 * Installs the dim studio-cube IBL that stands in until the first pano hop.
 *
 * Async because the WebGPU PMREM generator has to wait for `renderer.init()`
 * (see `cabinPmrem.ts`); resolves immediately on WebGL. That wait is what makes
 * the ownership check below load-bearing rather than defensive: `PanoEnvironment`
 * can legitimately install the real pano IBL first, and this fallback must not
 * stomp it when it finally resolves.
 */
async function installStudioEnvironmentFallback(
  scene: THREE.Scene,
  renderer: CabinRenderer,
): Promise<void> {
  const pmrem = createCabinPmrem(renderer);
  if (!pmrem) return;

  const envScene = new THREE.Scene();
  const envBoxGeo = new THREE.BoxGeometry(6, 4, 6);
  const envBoxMats = [
    new THREE.MeshBasicMaterial({ color: 0xc8bba8, side: THREE.BackSide }),
    new THREE.MeshBasicMaterial({ color: 0xb8b0a4, side: THREE.BackSide }),
    new THREE.MeshBasicMaterial({ color: 0xd8d4cc, side: THREE.BackSide }),
    new THREE.MeshBasicMaterial({ color: 0x1a1a1e, side: THREE.BackSide }),
    new THREE.MeshBasicMaterial({ color: 0xc4b8a8, side: THREE.BackSide }),
    new THREE.MeshBasicMaterial({ color: 0xb0a898, side: THREE.BackSide }),
  ];
  const envBox = new THREE.Mesh(envBoxGeo, envBoxMats);
  envScene.add(envBox);
  const envLight = new THREE.PointLight(0xfff5e0, 0.9, 10);
  envLight.position.set(0, 1.8, 0);
  envScene.add(envLight);

  // Whatever `scene.environment` is now is what this fallback is allowed to
  // replace. Anything else means someone took ownership while we were awaiting.
  const owned = scene.environment;
  try {
    const target = await pmrem.fromSceneAsync(envScene);
    if (scene.environment === owned) {
      scene.environment = target.texture;
    } else {
      // PanoEnvironment got there first and owns the environment from here on.
      target.dispose();
    }
  } catch (err) {
    console.warn('[LightingBuilder] studio environment IBL failed; cabin keeps analytic lights only', err);
  } finally {
    pmrem.dispose();
    envBoxGeo.dispose();
    envBoxMats.forEach(m => m.dispose());
  }
}

/**
 * Builds the complete lighting rig for a car interior.
 *
 * IBL ownership: this installs a *dim* room-cube PMREM as a fallback only.
 * `PanoEnvironment` replaces `scene.environment` on the first successful
 * pano hop and owns it thereafter — do not write scene.environment from
 * here after construction. The fallback install is asynchronous on WebGPU, so
 * it re-checks ownership before assigning and drops its own target if the pano
 * IBL landed first (`installStudioEnvironmentFallback`).
 *
 * Cabin sources (dash, dome, headlights, bounce, window fills) live on
 * `interiorGroup` so they stay in car-body space when the chassis yaws.
 * Hemisphere + sun stay on the scene root (world sky / sun).
 */
export function buildInteriorLighting(
  scene: THREE.Scene,
  interiorGroup: THREE.Group,
  renderer: CabinRenderer,
  _config: VehicleConfig,
  options: InteriorLightingOptions = {},
): InteriorLights {
  const quality = options.quality ?? 'high';

  void installStudioEnvironmentFallback(scene, renderer);

  const hemisphereLight = new THREE.HemisphereLight(0xfff5e0, 0x1a1a28, 0.12);
  scene.add(hemisphereLight);

  const ambientLight = new THREE.AmbientLight(0xffffff, 0.022);
  scene.add(ambientLight);

  // Warm instrument spill, not the vehicle accent. Accent stays on emissive
  // trim; a coloured point light here paints the wheel and the seat.
  const dashLight = new THREE.PointLight(DASH_SPILL_COLOR, 0, 1.9, 2);
  dashLight.position.set(DASH_SPILL_POSITION.x, DASH_SPILL_POSITION.y, DASH_SPILL_POSITION.z);
  interiorGroup.add(dashLight);

  const overheadLight = new THREE.DirectionalLight(0xfff8f0, 0.09);
  overheadLight.position.set(0.15, 1.7, -0.2);
  interiorGroup.add(overheadLight);

  let leftWindowLight: THREE.PointLight | undefined;
  let rightWindowLight: THREE.PointLight | undefined;
  if (quality !== 'low') {
    leftWindowLight = new THREE.PointLight(0xfff0dc, 0.1, 2.6, 2);
    leftWindowLight.position.set(-WINDOW_FILL.x, WINDOW_FILL.y, WINDOW_FILL.z);
    interiorGroup.add(leftWindowLight);

    rightWindowLight = new THREE.PointLight(0xfff0dc, 0.07, 2.6, 2);
    rightWindowLight.position.set(WINDOW_FILL.x, WINDOW_FILL.y, WINDOW_FILL.z);
    interiorGroup.add(rightWindowLight);
  }

  const headlightsLight = new THREE.SpotLight(0xffffcc, 0, 12, 0.42, 0.85, 1.4);
  headlightsLight.position.set(0, 0.78, -1.15);
  headlightsLight.target.position.set(0, 0.2, -8);
  interiorGroup.add(headlightsLight);
  interiorGroup.add(headlightsLight.target);

  // Headlight / wet-road bounce. Low between the knees, ~0.45 m clear of the
  // dash block: at the old (0, 0.52, -0.7) it sat 5 cm off the lower dash face
  // and painted a cream hot ring beside the column, brighter than the cluster.
  const interiorBounceLight = new THREE.PointLight(0xffc080, 0, 1.6, 2);
  interiorBounceLight.position.set(0, 0.42, -0.3);
  interiorGroup.add(interiorBounceLight);

  // The dome is a recessed lamp: it throws light down, not sideways. As an
  // omni point light it lit the windshield's pale tint as hard as the seats,
  // so switching it on at night laid a grey veil over the road (sky through
  // the glass 47 → 76 of 255) while the wheel stayed black. A wide downward
  // cone with a full penumbra falls off like a diffuser: seats and console
  // under it, the wheel and dash top at its edge, and the windshield centre
  // (~77° off axis) at the rim where the penumbra has reached zero. It sits above the fixture and the headliner
  // underside, both of which face away from it, so neither gets a hot spot.
  // Decay 1.5, not 2: the diffuser is a 22 cm disc, not a point, and the
  // flatter falloff keeps the headrests from out-shining the dash.
  const domeLightSource = new THREE.SpotLight(0xffe8b0, 0, 3.2, 1.35, 1, 1.5);
  domeLightSource.position.set(DOME_LAMP.x, 1.58, DOME_LAMP.z);
  domeLightSource.target.position.set(DOME_LAMP.x, 0, DOME_LAMP.z);
  interiorGroup.add(domeLightSource);
  interiorGroup.add(domeLightSource.target);

  // Real-sun directional light — world-fixed so it stays with the sky as the
  // car yaws. Position/colour/intensity come from SunCalc each update.
  const sunLight = new THREE.DirectionalLight(0xfff4e6, 0);
  sunLight.position.set(0, 20, 0);
  scene.add(sunLight);
  scene.add(sunLight.target);
  // Shadowed by the car body, analytically (`sunAperture.ts`). A node, so WebGPU
  // only: the `?cabin=webgl` fallback keeps the plain light.
  // The sky falls off from the windows the same way (`skyAperture.ts`).
  if (getCabinMaterialBackend() === 'webgpu') {
    const tsl = getCabinTslApi();
    const roof = options.roofShade ?? (() => 0);
    Object.assign(sunLight, { colorNode: tsl?.createSunThroughGlassNode(sunLight, roof) });
    Object.assign(hemisphereLight, {
      colorNode: tsl?.createSkyThroughGlassNode(hemisphereLight, roof, options.effectiveNight ?? (() => 0)),
    });
  }

  return {
    hemisphereLight,
    ambientLight,
    overheadLight,
    leftWindowLight,
    rightWindowLight,
    headlightsLight,
    interiorBounceLight,
    domeLightSource,
    dashLight,
    sunLight,
  };
}
