/**
 * Pure night/day intensity ramps for the cabin light rig.
 * LightingManager applies these as lerp targets; keep this file Three-free
 * so the look can be unit-tested without a WebGL context.
 */

export interface CabinFillTargets {
  hemi: number;
  ambient: number;
  overhead: number;
  leftWindow: number;
  rightWindow: number;
  bounce: number;
  dash: number;
  dome: number;
  headlights: number;
}

export interface CabinEmitterTargets {
  cluster: number;
  centerDisplay: number;
  clock: number;
  domeFixture: number;
  domeSwitch: number;
}

export interface CabinRampInput {
  /** 0 = full day, 1 = full night (max of preset + sun altitude). */
  effectiveNight: number;
  /** 0-1 rain / overcast. */
  rain: number;
  headlightsOn: boolean;
  domeLightOn: boolean;
  /** Science-lab clinical theme: cooler, slightly brighter day fill; pale trim, so less lamp spill at night. */
  clinical?: boolean;
  /**
   * -1…1 lateral sun position in the car's frame (`sunSideFromBearing`):
   * +1 = sun low off the passenger (right) window, -1 = low off the driver's
   * window, 0 = overhead, dead ahead/behind, or below the horizon. Shifts the
   * day window fill toward the sun side so the cabin reads as lit from one
   * window. Omitted = balanced.
   */
  sunSide?: number;
}

/**
 * Lateral sun component in the car's frame. `bearingRad` is the car-relative
 * sun bearing (0 = ahead, +π/2 = right); the horizontal x-component is
 * `sin(bearing) · cos(altitude)`, weighted by a second `cos(altitude)` so a
 * high sun pours through the windscreen/roofline evenly while a low sun
 * (golden hour) lands on one side. Below the horizon there is no direct sun
 * to take a side.
 */
export function sunSideFromBearing(bearingRad: number, altitudeRad: number): number {
  if (altitudeRad <= 0) return 0;
  const cosAlt = Math.cos(altitudeRad);
  const side = Math.sin(bearingRad) * cosAlt * cosAlt;
  return Math.max(-1, Math.min(1, side));
}

/**
 * Left/right multipliers for the day window fills. They average to 1 so the
 * total daylight entering the cabin does not change with heading — it just
 * moves to the sun side. Rain/overcast diffuses the skylight and flattens
 * the split back toward even.
 */
export function windowFillBalance(sunSide: number, rain: number): { left: number; right: number } {
  const side = Math.max(-1, Math.min(1, sunSide));
  const r = Math.max(0, Math.min(1, rain));
  const split = side * 0.6 * (1 - r);
  return { left: 1 - split, right: 1 + split };
}

/** Sun depth below the horizon at which the cabin is fully in night: nautical twilight (~12°). */
const FULL_NIGHT_DEPTH = 0.21;

/** Below-horizon night factor; fully night by nautical twilight. */
export function sunNightFactorFromAltitude(altitudeRad: number): number {
  if (altitudeRad >= 0) return 0;
  return Math.min(1, -altitudeRad / FULL_NIGHT_DEPTH);
}

/**
 * Sun altitude to light the cabin with, given the night the road is drawn at.
 * The night slider and the grades move the road's night without moving the sun,
 * so a sun left below the horizon must not hold the cabin in the dark beside a
 * road that is back in daylight. Above the horizon the sun is taken as it is.
 */
export function cabinSunAltitude(altitudeRad: number, roadNight: number): number {
  return Math.max(altitudeRad, -Math.max(0, Math.min(1, roadNight)) * FULL_NIGHT_DEPTH);
}

/** Golden hour: 1 with the sun on the horizon, 0 from ~20° away from it. */
export function goldenHourFactor(altitudeRad: number): number {
  return Math.max(0, 1 - Math.abs(Math.sin(altitudeRad)) / 0.35);
}

/** Direct-sun strength: ramps in over the first ~14° of altitude. */
export function sunStrengthFromAltitude(altitudeRad: number): number {
  return Math.max(0, Math.min(1, Math.sin(altitudeRad) / 0.25));
}

/**
 * Emitter colours. Intensities live in the ramps below; these are the
 * colours those intensities multiply.
 *
 * Content maps (dials, clock, location panel) must emit white. Three.js
 * does `emissive * emissiveMap`, so a dark or accent tint crushes the
 * painted glyphs — the old dial well (`0x002211`) left the cluster dark
 * while the backplate carried a flat accent slab.
 */
export const CONTENT_MAP_EMISSIVE = 0xffffff;

/** Recess behind the dials. Dark enough that the cluster ramp cannot turn it into a slab. */
export const CLUSTER_WELL_EMISSIVE = 0x10120e;

/** Housing behind the infotainment screen. The live screen is the emitter. */
export const DISPLAY_HOUSING_EMISSIVE = 0x0e1012;

/** Cortianics HUD bar: a blank strip with no content, so it idles under the cluster. */
export const CORTIANICS_HUD_EMISSIVE = 0x2c3f45;

/**
 * Backlit legends on the centre-stack controls: button lettering, knob ticks,
 * the hazard triangle (registry base, `cabinGlowScale` multiplies it). Only the
 * marking emits, never the cap, so it can be as bright as the gauge rings and
 * still put a fraction of their light on screen.
 */
export const LEGEND_GLOW = 0.45;
export const LEGEND_EMISSIVE = 0xffb060;

/** Red push-button faces (hazard, start): a dim tell-tale under their legends. */
export const RED_BUTTON_GLOW = 0.05;

/**
 * Roughness of every lit screen on the dash. An anti-glare coating: the
 * instrument spill is a point light standing in for the screens' own glow, and
 * anything glossier (they were 0.25-0.35, two under polished glass) mirrors it
 * back at the driver as a cream patch with a white dot in it.
 */
export const SCREEN_ROUGHNESS = 0.7;

/**
 * Registry bases of the two accent outlines on the dash. The gauge rings lead:
 * at 0.55 the infotainment frame was the brightest line in the night cabin.
 */
export const CLUSTER_RING_GLOW = 0.36;
export const DISPLAY_FRAME_GLOW = 0.22;

/** Registry base of the light line along the dash roll: 1.9 m long, so well under the rings. */
export const DASH_EDGE_GLOW = 0.14;

/**
 * Linear albedo scale for lacquered accent trim (dash strips, gauge bezel
 * rings, display frame, shifter knob, stalk tips). The accent is a *light*:
 * it belongs on `emissive`, which `cabinGlowScale` takes to ~0 by day. Painted
 * at full strength into the albedo as well, the sun and pano IBL lit the trim
 * as saturated neon plastic in daylight — the night colour never left. At
 * 0.15 the trim reads as smoked lacquer with a hint of the hue by day, the
 * same ratio as the Cortianics ambient strip (0x55120f under 0xdc201c).
 */
export const ACCENT_TRIM_ALBEDO_SCALE = 0.15;

/**
 * Dash point-light spill. Warm instrument bounce, not `accentColor`:
 * a green point light paints the wheel and the leather.
 */
export const DASH_SPILL_COLOR = 0xffe6c2;

/** Daytime sun directional intensity before weather attenuation. */
export function sunBaseIntensityFromStrength(strength: number): number {
  return strength * 1.55;
}

/** Preset night must dim the real sun too, even when SunCalc still reports daylight. */
export function sunIntensityUnderWeather(base: number, rain: number, effectiveNight: number): number {
  const day = 1 - Math.max(0, Math.min(1, effectiveNight));
  return base * (1 - Math.max(0, Math.min(1, rain)) * 0.75) * day;
}

/**
 * Peak opacity of the low-sun shaft cards (`SunShafts`). They add in linear
 * light, where dash and leather sit around 0.02–0.08, and at a low sun they lie
 * almost flat between the driver's eye and the dash. At the old 0.14 they
 * out-shone everything behind them: a flat brown haze, not shafts.
 */
const SUN_SHAFT_PEAK = 0.04;

/** Shaft opacity: a low-sun band, in above ~1° of altitude and gone by ~25°; rain kills it. */
export function sunShaftOpacity(altitudeRad: number, rain: number): number {
  if (altitudeRad <= 0.02) return 0;
  const sinAlt = Math.sin(altitudeRad);
  const lowSun = Math.min(1, sinAlt / 0.06) * Math.max(0, Math.min(1, 1 - (sinAlt - 0.1) / 0.32));
  return SUN_SHAFT_PEAK * lowSun * (1 - Math.max(0, Math.min(1, rain)) * 0.85);
}

/** Linear RGB, 0–1 per channel. */
export type LinearRgb = readonly [number, number, number];

/** Rec. 709 relative luminance of a linear RGB triplet. */
export function linearLuminance(rgb: LinearRgb): number {
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

/**
 * How far rain pulls the sun / sky tints toward overcast grey. Capped below 1
 * so a downpour at golden hour keeps a trace of warmth instead of going flat.
 */
export function overcastTintMix(rain: number): number {
  return Math.max(0, Math.min(1, rain)) * 0.65;
}

/**
 * Cool bias of the overcast grey (per channel, multiplies luminance). Weighted
 * by Rec. 709 these sum just under 1, so the grey is never brighter than the
 * colour it replaces.
 */
const OVERCAST_BIAS: LinearRgb = [0.97, 0.99, 1.03];

/**
 * Overcast skies are grey. Without this the rain dimmed the sun but kept its
 * colour, so a wet golden hour still painted the leather orange and a rainy
 * night stayed moonlight-blue. The tint is pulled toward a slightly cool grey
 * of its *own* luminance: rain desaturates, it never brightens (the #171
 * night floor holds), and rain 0 returns the input unchanged.
 */
export function overcastTint(rgb: LinearRgb, rain: number): [number, number, number] {
  const mix = overcastTintMix(rain);
  if (mix <= 0) return [rgb[0], rgb[1], rgb[2]];
  const lum = linearLuminance(rgb);
  return [
    rgb[0] + (lum * OVERCAST_BIAS[0] - rgb[0]) * mix,
    rgb[1] + (lum * OVERCAST_BIAS[1] - rgb[1]) * mix,
    rgb[2] + (lum * OVERCAST_BIAS[2] - rgb[2]) * mix,
  ];
}

/**
 * Recolours the pano the cabin reflects, per linear texel:
 * `texel * keep + luminance(texel) * add`. Every tone below has luminance ~1,
 * so this moves hue and saturation only; `iblIntensityFromNight` owns the level.
 */
export interface SkyGrade {
  keep: number;
  add: LinearRgb;
}

/** The photograph as it was taken. */
export const NEUTRAL_SKY_GRADE: SkyGrade = { keep: 1, add: [0, 0, 0] };

/** Low-sun sky: the rig's golden sky tint (`SKY_GOLDEN`) at luminance 1. */
const GOLDEN_SKY_TONE: LinearRgb = [1.56, 0.89, 0.43];

/** Moonlit sky: grey with a trace of cool. More, and trim beside the warm dash spill turns lavender. */
const NIGHT_SKY_TONE: LinearRgb = [0.95, 1.0, 1.14];

/** Share of the photo's own colour that golden hour / night replace. Night matches `applyNight` on the road. */
const GOLDEN_SKY_MIX = 0.6;
const NIGHT_SKY_MIX = 0.55;

/**
 * Colour of the sky the cabin reflects. Street View panos are daylight photos,
 * so the map holds a blue noon sky whatever the sun, the night ramp and the rain
 * have done to the lamps. The dash roll and the glass-side trim mirror it, and
 * stayed navy through golden hour, a downpour and the night.
 *
 * Golden hour and night share the first mix (night takes over as it falls);
 * rain then greys the result by the same amount it greys the lamps.
 */
export function skyGrade(input: { sunAltitude: number; effectiveNight: number; rain: number }): SkyGrade {
  const night = Math.max(0, Math.min(1, input.effectiveNight));
  const golden = goldenHourFactor(input.sunAltitude) * (1 - night) * GOLDEN_SKY_MIX;
  const moonlit = night * NIGHT_SKY_MIX;
  const grey = overcastTintMix(input.rain);
  const tone = (c: 0 | 1 | 2) =>
    (golden * GOLDEN_SKY_TONE[c] + moonlit * NIGHT_SKY_TONE[c]) * (1 - grey) + OVERCAST_BIAS[c] * grey;
  return { keep: (1 - golden - moonlit) * (1 - grey), add: [tone(0), tone(1), tone(2)] };
}

/** Pano IBL level with the sun on the horizon (1 = sun ~14° up or higher). */
export const HORIZON_IBL_LEVEL = 0.45;

/** Pano IBL level at full night, whatever the sun was doing before. */
const NIGHT_IBL_LEVEL = 0.18;

/**
 * The same for a cabin in pale trim. The lab's dash and doors return about ten
 * times the light the dark cabins do, so the level that just lifts black leather
 * out of black left them brighter than the cluster and the road outside.
 */
const NIGHT_IBL_LEVEL_PALE = 0.09;

/** Share of the instrument spill and headlight bounce a pale cabin needs for the same reason. */
const PALE_SPILL = 0.5;

/**
 * Daytime pano IBL level for a direct-sun strength (`sunStrengthFromAltitude`).
 * Street View panos are photographed in daylight, so at golden hour the map
 * still holds a midday sky. Left at full level it added the warm low sun *on
 * top of* noon skylight and the cabin came out brighter than at midday. The
 * real sky dims as the sun drops; following it lets the low sun model the cabin.
 */
export function dayIblLevel(sunStrength: number): number {
  const s = Math.max(0, Math.min(1, sunStrength));
  return HORIZON_IBL_LEVEL + (1 - HORIZON_IBL_LEVEL) * s;
}

/**
 * Pano IBL contribution: keep enough by day for leather/dash, dim hard at
 * night. `dayLevel` (`dayIblLevel`) is where the night ramp starts from; the
 * night end is fixed, so a low sun never lowers the #171 night floor. `clinical`
 * is the pale lab trim, which needs less to reach the same floor.
 */
export function iblIntensityFromNight(effectiveNight: number, dayLevel = 1, clinical = false): number {
  const n = Math.max(0, Math.min(1, effectiveNight));
  const nightLevel = clinical ? NIGHT_IBL_LEVEL_PALE : NIGHT_IBL_LEVEL;
  return dayLevel + (nightLevel - dayLevel) * n;
}

/**
 * How far into the body a surface sits: `footwell` (floor, mats, firewall,
 * sills), `console` (between the seats), `seat` (leather, at window height).
 */
export type CabinDepth = 'footwell' | 'console' | 'seat';

const SKY_VISIBILITY: Record<CabinDepth, { roofed: number; open: number }> = {
  footwell: { roofed: 0.12, open: 0.3 },
  console: { roofed: 0.2, open: 0.4 },
  seat: { roofed: 0.55, open: 0.8 },
};

/**
 * Share of the pano / sky fill that reaches a surface past the car body (1 =
 * open sky). An open car lets more in, but its floor is still a well. Applied
 * per material by `shadeFromSky`; direct light and emitters are not scaled.
 */
export function skyVisibility(depth: CabinDepth, hasRoof: boolean): number {
  const { roofed, open } = SKY_VISIBILITY[depth];
  return hasRoof ? roofed : open;
}

export interface MirrorGlassLook {
  /** Unlit glass with no rear feed behind it. */
  glass: LinearRgb;
  /** Dim centre band that marks the feed as unavailable. */
  label: LinearRgb;
  /** Scale on photographs shown in a mirror (rear sample, vanity pano). */
  photoGain: number;
}

/**
 * Mirror glass by night factor. The mirrors are unlit shaders, so nothing in
 * the light rig dims them: whatever this returns is what the driver sees.
 *
 * By day the empty glass is smoked, between the housing and the dash face. At
 * night it sinks to an auto-dimmed near-black with the band barely lifted off
 * it, well under the cluster. The photographs are always daylight, so they take
 * a gain that lands them near the graded night road rather than the original.
 */
export function mirrorGlassLook(effectiveNight: number): MirrorGlassLook {
  const n = Math.max(0, Math.min(1, effectiveNight));
  const mix = (day: number, night: number) => day + (night - day) * n;
  return {
    glass: [mix(0.03, 0.0032), mix(0.036, 0.0038), mix(0.045, 0.0048)],
    label: [mix(0.085, 0.009), mix(0.1, 0.0105), mix(0.12, 0.013)],
    photoGain: mix(0.92, 0.05),
  };
}

/**
 * Accent-trim / button backlight scale.
 * Day: almost off so bezels don't keep a night-cyan wash.
 * Night: trim reads as stitch/edge glow, not a second light rig.
 */
export function cabinGlowScale(
  night: number,
  headlightsOn: boolean,
  breathe: number
): number {
  const n = Math.max(0, Math.min(1, night));
  return 0.07 + n * 1.05 + (headlightsOn ? n * 0.12 : 0) + breathe;
}

/**
 * Day share (1 → 0) of the broad fill a vehicle variant plugin brings along
 * (science-lab ambient + overhead, limousine mood ambient). Ambient and
 * directional lights ignore distance, so a fill meant for the rear rack or the
 * lounge lands on the dash and the windshield tint too. The base rig owns the
 * night floor (`cabinFillTargets`); a variant adds nothing to it.
 */
export function variantFillScale(effectiveNight: number): number {
  return 1 - Math.max(0, Math.min(1, effectiveNight));
}

/** Cabin-side headlight spot: trace by day, full at night, 0 when off. */
export function headlightsSpotIntensity(on: boolean, night: number): number {
  if (!on) return 0;
  return 0.04 + Math.max(0, Math.min(1, night)) * 0.16;
}

export function cabinFillTargets(input: CabinRampInput): CabinFillTargets {
  const night = Math.max(0, Math.min(1, input.effectiveNight));
  const day = 1 - night;
  const rain = Math.max(0, Math.min(1, input.rain));
  const direct = 1 - rain * 0.75;
  const diffuse = 1 - rain * 0.3;
  const clinical = input.clinical ? 1.35 : 1;

  // Day fill is a soft base. The sun directional (up to ~1.55) and the pano
  // IBL are what model leather and the dash; a stronger hemi/overhead pair
  // flattens them into grey plastic.
  const hemi = (0.12 * day * clinical + 0.008 * night) * diffuse;
  const ambient = (0.022 * day * clinical + 0.002 * night) * diffuse;
  const overhead = 0.09 * day * direct * clinical;
  // Window fills: the day term follows the sun side (a low sun off the
  // driver's window lights the driver's side), the night term is a flat
  // streetlight hint. The driver-side bias in the base values stays.
  const balance = windowFillBalance(input.sunSide ?? 0, rain);
  const leftWindow = (0.1 * day * clinical * balance.left + 0.008 * night) * diffuse;
  const rightWindow = (0.07 * day * clinical * balance.right + 0.006 * night) * diffuse;

  // Headlights: a little dash bounce, not a cabin flood. Rain adds bounce
  // (wet road scatter) instead of extra ambient; with the lamps on at night
  // the wet road throws some of their beam back up at the dash.
  const spill = input.clinical ? PALE_SPILL : 1;
  const bounce =
    (input.headlightsOn ? night * 0.14 * spill : 0) +
    rain * 0.1 * (0.3 + day * 0.7) +
    (input.headlightsOn ? rain * night * 0.05 * spill : 0);
  // The spill sits ~0.45 m off the dash face (`DASH_SPILL_POSITION`), so it
  // lands as a patch between the cluster and the centre stack. At the old
  // 0.22 + 0.1 that patch out-shone the cluster at night; half that keeps it
  // a glow around the instruments.
  const dash =
    (night * 0.11 +
      (input.headlightsOn ? night * 0.05 : 0) +
      (input.domeLightOn ? 0.02 : 0)) * spill;
  // Downward spot (LightingBuilder). 4.5 puts the wheel rim and seats at a
  // readable warm level at night without clipping what sits right under it
  // (real-GPU shots, luma 0–255, dome off → on: wheel 5 → 35, dash top
  // 4 → 25, seats/floor 6 → 20, sky through the windshield 52 → 53).
  const dome = input.domeLightOn ? 4.5 : 0;
  // The spot lands on the hood/road edge. In daylight a lit lamp is invisible
  // against the sun, so the cabin-side spot keeps only a trace by day and
  // reaches full strength at night (night = 1 is the old flat 0.2).
  const headlights = headlightsSpotIntensity(input.headlightsOn, night);

  return {
    hemi,
    ambient,
    overhead,
    leftWindow,
    rightWindow,
    bounce,
    dash,
    dome,
    headlights,
  };
}

export function cabinEmitterTargets(input: CabinRampInput): CabinEmitterTargets {
  const night = Math.max(0, Math.min(1, input.effectiveNight));
  const hl = input.headlightsOn ? night * 0.08 : 0;

  return {
    // Cluster backplate: the dark well the dials sit in. It glows only enough
    // to separate the well from the dash; the dials (gaugeDialGlow) carry the
    // light, or the whole cluster reads as one flat neon slab at night.
    cluster: 0.03 + night * 0.09 + hl * 0.5,
    centerDisplay: 0.24 + night * 0.42 + hl * 0.5,
    clock: 0.28 + night * 0.48,
    // Fixture emissive 0xffe8b0. Above ~0.9 the red channel clips under
    // NoToneMapping and the disc goes white; 0.85 stays a warm diffuser.
    // The point light is on another layer so it cannot blast this mesh.
    domeFixture: input.domeLightOn ? 0.85 : 0,
    domeSwitch: input.domeLightOn ? 0.45 : 0,
  };
}

/**
 * Additive halo around each lit gauge ring. It peaks on the ring and is gone
 * within a few centimetres (`CabinEmitterGlow`): the old single quad over the
 * whole well peaked between the dials, where nothing emits. Keep it well under
 * the ring's own `CLUSTER_RING_GLOW`; at 0.36 the cluster was a neon sign.
 */
export function dialHaloLevel(input: CabinRampInput): number {
  const night = Math.max(0, Math.min(1, input.effectiveNight));
  return night * 0.12 + (input.headlightsOn ? night * 0.02 : 0);
}

/** Wash the edge light throws on the dash face under the roll. Night only: the sun swamps it. */
export function edgeWashLevel(input: CabinRampInput): number {
  const night = Math.max(0, Math.min(1, input.effectiveNight));
  return night * 0.07 + (input.headlightsOn ? night * 0.01 : 0);
}

/** Halo along the Cortianics ambient strip: a faint lift on the dash behind it. */
export function stripGlowLevel(input: CabinRampInput): number {
  const night = Math.max(0, Math.min(1, input.effectiveNight));
  return night * 0.1 + (input.headlightsOn ? night * 0.02 : 0);
}

/**
 * Additive halo on the headliner around the dome lamp. Night-weighted: by day
 * the lens itself reads as "on", and a full halo against a sunlit headliner
 * looks like a sticker, so keep it a faint hint until the sun is down.
 */
export function domeGlowLevel(input: CabinRampInput): number {
  if (!input.domeLightOn) return 0;
  const night = Math.max(0, Math.min(1, input.effectiveNight));
  return 0.07 + night * 0.43;
}

/**
 * Dome light bounced off the seats and floor onto the headliner (emissive, at
 * the pool's centre; `headlinerBounceProfile` spreads it). The lamp points
 * down, so without this it burned in a pure black roof. Linear, and small: the
 * roof should come up out of black, not compete with the lens or the cluster.
 * By day the sun's own bounce swamps it.
 */
export function headlinerBounceLevel(input: CabinRampInput): number {
  if (!input.domeLightOn) return 0;
  const night = Math.max(0, Math.min(1, input.effectiveNight));
  return 0.003 + night * 0.029;
}

/**
 * Infotainment screen glow (CenterDisplay.setNightGlow).
 * Matches the `centerDisplay` emitter ramp above so the live screen and the
 * dash placeholder behind it agree at every night factor: readable by day,
 * brightest cabin object family at night without blooming.
 */
export function centerDisplayGlowFromNight(night: number): number {
  return 0.24 + Math.max(0, Math.min(1, night)) * 0.42;
}

/**
 * VFD location-panel glow (LocationPanel.setNightGlow).
 * Hotter baseline than the infotainment screen so the road name stays
 * legible in daylight; same clamping contract.
 */
export function locationPanelGlowFromNight(night: number): number {
  return 0.6 + Math.max(0, Math.min(1, night)) * 0.6;
}

export interface GaugeGlowInput {
  /** 0 = full day, 1 = full night (max of preset + sun altitude). */
  effectiveNight: number;
  headlightsOn: boolean;
  /** 0-1 tacho fraction: revs lift the dial wash and the needle tip. */
  rpmFrac: number;
  /** 0-1 ambient breathing phase; 0 under reduced motion. */
  breathe: number;
}

/**
 * Dial-face backlight (drives the gauge `emissiveMap`).
 * Day floor is deliberately low — the dial well is shaded, so the face should
 * read by IBL, not by a green wash that survives full sun. The headlight bump
 * matches the rest of the rig: instrument backlighting comes up with the lamps.
 */
export function gaugeDialGlow(input: GaugeGlowInput): number {
  const night = Math.max(0, Math.min(1, input.effectiveNight));
  const rpm = Math.max(0, Math.min(1, input.rpmFrac));
  return (
    0.08 +
    night * 0.62 +
    (input.headlightsOn ? night * 0.1 : 0) +
    input.breathe * 0.04 +
    rpm * 0.06
  );
}

/**
 * Needle emissive. Needles are painted metal with a lit tip — by day they
 * should catch highlights rather than emit, at night they are the sharpest
 * thing in the cluster.
 */
export function gaugeNeedleGlow(input: GaugeGlowInput): number {
  const night = Math.max(0, Math.min(1, input.effectiveNight));
  const rpm = Math.max(0, Math.min(1, input.rpmFrac));
  return (
    0.14 +
    night * 0.72 +
    (input.headlightsOn ? night * 0.12 : 0) +
    input.breathe * 0.05 +
    rpm * 0.18
  );
}
