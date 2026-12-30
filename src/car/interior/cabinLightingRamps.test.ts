import { describe, expect, it } from 'vitest';
import { GLOW_GAIN } from './CabinEmitterGlow';
import {
  CLUSTER_RING_GLOW,
  CLUSTER_WELL_EMISSIVE,
  CONTENT_MAP_EMISSIVE,
  DASH_SPILL_COLOR,
  DISPLAY_FRAME_GLOW,
  DISPLAY_HOUSING_EMISSIVE,
  HORIZON_IBL_LEVEL,
  NEUTRAL_SKY_GRADE,
  cabinEmitterTargets,
  cabinFillTargets,
  cabinGlowScale,
  cabinSunAltitude,
  centerDisplayGlowFromNight,
  dayIblLevel,
  dialHaloLevel,
  domeGlowLevel,
  gaugeDialGlow,
  gaugeNeedleGlow,
  goldenHourFactor,
  headlightsSpotIntensity,
  iblIntensityFromNight,
  linearLuminance,
  locationPanelGlowFromNight,
  overcastTint,
  overcastTintMix,
  skyGrade,
  stripGlowLevel,
  edgeWashLevel,
  DASH_EDGE_GLOW,
  sunBaseIntensityFromStrength,
  sunNightFactorFromAltitude,
  sunSideFromBearing,
  sunStrengthFromAltitude,
  sunIntensityUnderWeather,
  sunShaftOpacity,
  variantFillScale,
  windowFillBalance,
} from './cabinLightingRamps';

const DEG = Math.PI / 180;

describe('cabinLightingRamps', () => {
  it('treats altitudes at or below the horizon as night, full by nautical twilight', () => {
    expect(sunNightFactorFromAltitude(10 * DEG)).toBe(0);
    expect(sunNightFactorFromAltitude(0)).toBe(0);
    expect(sunNightFactorFromAltitude(-6 * DEG)).toBeGreaterThan(0.4);
    expect(sunNightFactorFromAltitude(-12 * DEG)).toBeCloseTo(1, 2);
    expect(sunNightFactorFromAltitude(-20 * DEG)).toBe(1);
  });

  it('ramps direct sun in over the first ~14° and maps that to a usable directional intensity', () => {
    expect(sunStrengthFromAltitude(-5 * DEG)).toBe(0);
    expect(sunStrengthFromAltitude(0)).toBe(0);
    const mid = sunStrengthFromAltitude(8 * DEG);
    expect(mid).toBeGreaterThan(0.4);
    expect(mid).toBeLessThan(1);
    expect(sunStrengthFromAltitude(20 * DEG)).toBe(1);
    expect(sunBaseIntensityFromStrength(1)).toBeCloseTo(1.55, 5);
  });

  it('dims IBL hard at night so the room-cube / pano map does not wash the cabin', () => {
    expect(iblIntensityFromNight(0)).toBe(1);
    expect(iblIntensityFromNight(1)).toBeCloseTo(0.18, 5);
    expect(iblIntensityFromNight(0.5)).toBeCloseTo(0.59, 5);
  });

  it('dims the daylight pano IBL with a low sun, and leaves a high sun alone', () => {
    const at = (deg: number) => dayIblLevel(sunStrengthFromAltitude(deg * DEG));
    expect(at(15)).toBe(1);
    expect(at(60)).toBe(1);
    // Golden hour: below midday, still the larger share of the skylight.
    expect(at(4.6)).toBeGreaterThan(0.55);
    expect(at(4.6)).toBeLessThan(0.7);
    expect(at(0)).toBe(HORIZON_IBL_LEVEL);
    expect(at(-10)).toBe(HORIZON_IBL_LEVEL);
  });

  it('IBL falls all the way from midday to night without a step, to the same night floor', () => {
    const ibl = (deg: number) => iblIntensityFromNight(
      sunNightFactorFromAltitude(deg * DEG),
      dayIblLevel(sunStrengthFromAltitude(deg * DEG)),
    );
    let prev = ibl(20);
    for (let deg = 19.75; deg >= -15; deg -= 0.25) {
      const next = ibl(deg);
      expect(next).toBeLessThanOrEqual(prev + 1e-9);
      expect(prev - next).toBeLessThan(0.02);
      prev = next;
    }
    // Night is the same whether the sun set or the preset was switched at noon.
    expect(ibl(-15)).toBeCloseTo(0.18, 5);
    expect(iblIntensityFromNight(1, 1)).toBeCloseTo(0.18, 5);
    expect(iblIntensityFromNight(1, HORIZON_IBL_LEVEL)).toBeCloseTo(0.18, 5);
  });

  it('keeps accent glow nearly off by day and raises it at night', () => {
    expect(cabinGlowScale(0, false, 0)).toBeCloseTo(0.07, 5);
    expect(cabinGlowScale(1, false, 0)).toBeCloseTo(1.12, 5);
    expect(cabinGlowScale(1, true, 0)).toBeGreaterThan(cabinGlowScale(1, false, 0));
    expect(cabinGlowScale(0, true, 0)).toBeCloseTo(0.07, 5);
  });

  it('night + headlights: dark fill, cluster-local dash spill, no ambient blanket', () => {
    const fill = cabinFillTargets({
      effectiveNight: 1,
      rain: 0,
      headlightsOn: true,
      domeLightOn: false,
    });
    expect(fill.hemi).toBeLessThan(0.02);
    expect(fill.ambient).toBeLessThan(0.01);
    expect(fill.overhead).toBe(0);
    expect(fill.dome).toBe(0);
    expect(fill.headlights).toBeGreaterThan(0);
    expect(fill.headlights).toBeLessThan(0.35);
    // Faint spill: at 0.32 the patch above the cluster measured luma 56 against
    // the cluster's 36 (software WebGPU, sedan, driver framing).
    expect(fill.dash).toBeGreaterThan(0.12);
    expect(fill.dash).toBeLessThan(0.2);
    expect(fill.bounce).toBeGreaterThan(0.1);
    expect(fill.bounce).toBeLessThan(0.2);
  });

  it('headlights lift the dash spill and bounce only a little at night', () => {
    const base = { effectiveNight: 1, rain: 0, domeLightOn: false };
    const off = cabinFillTargets({ ...base, headlightsOn: false });
    const on = cabinFillTargets({ ...base, headlightsOn: true });
    expect(off.bounce).toBe(0);
    expect(on.dash).toBeGreaterThan(off.dash);
    expect(on.dash).toBeLessThan(off.dash * 1.6);
  });

  it('dome halo is night-weighted: faint by day, strong at night', () => {
    const base = { rain: 0, headlightsOn: false, domeLightOn: true };
    const day = domeGlowLevel({ ...base, effectiveNight: 0 });
    const night = domeGlowLevel({ ...base, effectiveNight: 1 });
    expect(day).toBeGreaterThan(0);
    expect(day).toBeLessThan(0.1);
    // Behind the lens now, so only its outer ring shows: strong, but it must
    // not wash the headliner out to the lens's own brightness.
    expect(night).toBeGreaterThan(0.4);
    expect(night).toBeLessThan(0.6);
    expect(domeGlowLevel({ ...base, domeLightOn: false, effectiveNight: 1 })).toBe(0);
  });

  it('night + dome on: overhead fixture is a real source; fills stay low', () => {
    const fill = cabinFillTargets({
      effectiveNight: 1,
      rain: 0,
      headlightsOn: false,
      domeLightOn: true,
    });
    const emit = cabinEmitterTargets({
      effectiveNight: 1,
      rain: 0,
      headlightsOn: false,
      domeLightOn: true,
    });
    // The toggle has to be a visible change on seats/wheel/floor (real-GPU
    // shots, luma 0–255, dome off → on: wheel 5 → 35, seats/floor 6 → 20), and
    // the dome stays the dominant source — the cluster spill is a small
    // fraction of it. The upper bound keeps what sits right under the lamp
    // (headrests, console) from clipping.
    expect(fill.dome).toBeGreaterThan(3.5);
    expect(fill.dome).toBeLessThan(6);
    expect(fill.dash).toBeLessThan(fill.dome * 0.1);
    expect(fill.hemi).toBeLessThan(0.02);
    expect(emit.domeFixture).toBeGreaterThan(0.7);
    expect(emit.domeFixture).toBeLessThanOrEqual(0.9);
    // The dials carry the cluster's light; the backplate well stays under them
    // so the cluster doesn't read as one flat neon slab.
    const dial = gaugeDialGlow({ effectiveNight: 1, headlightsOn: false, rpmFrac: 0, breathe: 0 });
    expect(emit.cluster).toBeGreaterThan(0.08);
    expect(emit.cluster).toBeLessThan(dial * 0.5);
    expect(domeGlowLevel({
      effectiveNight: 1,
      rain: 0,
      headlightsOn: false,
      domeLightOn: true,
    })).toBeGreaterThan(0.4);
  });

  it('day: sun/IBL dominate; emissives stay on for displays only', () => {
    const fill = cabinFillTargets({
      effectiveNight: 0,
      rain: 0,
      headlightsOn: false,
      domeLightOn: false,
    });
    const emit = cabinEmitterTargets({
      effectiveNight: 0,
      rain: 0,
      headlightsOn: false,
      domeLightOn: false,
    });
    expect(fill.hemi).toBeGreaterThan(0.1);
    expect(fill.hemi).toBeLessThan(0.25);
    expect(fill.ambient).toBeLessThan(0.04);
    // Overhead is a soft fill. The sun directional (not this rig) is the key,
    // so a second overhead sun does not flatten the leather.
    expect(fill.overhead).toBeGreaterThan(0);
    expect(fill.overhead).toBeLessThan(0.12);
    expect(fill.overhead).toBeLessThan(fill.hemi);
    expect(fill.dome).toBe(0);
    expect(fill.dash).toBe(0);
    expect(emit.cluster).toBeLessThan(0.3);
    expect(emit.centerDisplay).toBeGreaterThan(0.15);
    expect(emit.domeFixture).toBe(0);
    for (const halo of [dialHaloLevel, stripGlowLevel, edgeWashLevel]) {
      expect(halo({ effectiveNight: 0, rain: 0, headlightsOn: true, domeLightOn: false })).toBe(0);
    }
  });

  it('the dash edge light comes up with the night, under the gauge rings', () => {
    const wash = (effectiveNight: number, headlightsOn = false) =>
      edgeWashLevel({ effectiveNight, rain: 0, headlightsOn, domeLightOn: false });
    expect(wash(0.5)).toBeGreaterThan(wash(0));
    expect(wash(1)).toBeGreaterThan(wash(0.5));
    expect(wash(1, true)).toBeGreaterThan(wash(1));
    // `setCabinGlowLevel` hides a glow at 0.02 and below.
    expect(wash(1)).toBeGreaterThan(0.02);
    expect(wash(1, true)).toBeLessThan(dialHaloLevel({ effectiveNight: 1, rain: 0, headlightsOn: true, domeLightOn: false }));
    expect(DASH_EDGE_GLOW).toBeLessThan(DISPLAY_FRAME_GLOW);
  });

  it('rain dims direct fill and adds bounce instead of ambient', () => {
    const clear = cabinFillTargets({
      effectiveNight: 0,
      rain: 0,
      headlightsOn: false,
      domeLightOn: false,
    });
    const rain = cabinFillTargets({
      effectiveNight: 0,
      rain: 1,
      headlightsOn: false,
      domeLightOn: false,
    });
    expect(rain.overhead).toBeLessThan(clear.overhead);
    expect(rain.hemi).toBeLessThan(clear.hemi);
    expect(rain.ambient).toBeLessThan(clear.ambient);
    expect(rain.bounce).toBeGreaterThan(clear.bounce);
    expect(rain.bounce).toBeGreaterThan(0.05);
  });

  it('clinical theme brightens day fill without lifting the night floor', () => {
    const day = cabinFillTargets({
      effectiveNight: 0,
      rain: 0,
      headlightsOn: false,
      domeLightOn: false,
      clinical: true,
    });
    const night = cabinFillTargets({
      effectiveNight: 1,
      rain: 0,
      headlightsOn: false,
      domeLightOn: false,
      clinical: true,
    });
    const sedanDay = cabinFillTargets({
      effectiveNight: 0,
      rain: 0,
      headlightsOn: false,
      domeLightOn: false,
    });
    const sedanNight = cabinFillTargets({
      effectiveNight: 1,
      rain: 0,
      headlightsOn: false,
      domeLightOn: false,
    });
    expect(day.hemi).toBeGreaterThan(sedanDay.hemi);
    expect(night.hemi).toBeLessThan(0.02);
    expect(night.ambient).toBeLessThan(0.01);
    expect(night.hemi).toBeCloseTo(sedanNight.hemi, 5);
    expect(night.ambient).toBeCloseTo(sedanNight.ambient, 5);
    expect(night.overhead).toBe(sedanNight.overhead);
    expect(night.leftWindow).toBeCloseTo(sedanNight.leftWindow, 5);
    expect(night.rightWindow).toBeCloseTo(sedanNight.rightWindow, 5);
  });

  it('pale lab trim gets less night sky and lamp spill, and the same by day', () => {
    // Same share of light on ~10x the albedo would out-shine the cluster and the road.
    expect(iblIntensityFromNight(1, 1, true)).toBeLessThan(iblIntensityFromNight(1) * 0.6);
    expect(iblIntensityFromNight(1, 1, true)).toBeGreaterThan(0.05); // #171: still readable
    expect(iblIntensityFromNight(0, 0.7, true)).toBe(iblIntensityFromNight(0, 0.7));
    // A low sun changes where the ramp starts, never the night floor.
    expect(iblIntensityFromNight(1, 0.45, true)).toBeCloseTo(iblIntensityFromNight(1, 1, true), 10);

    const night = { effectiveNight: 1, rain: 1, headlightsOn: true, domeLightOn: true };
    const pale = cabinFillTargets({ ...night, clinical: true });
    const dark = cabinFillTargets(night);
    expect(pale.dash).toBeCloseTo(dark.dash / 2, 6);
    expect(pale.bounce).toBeLessThan(dark.bounce);
    expect(pale.bounce).toBeGreaterThan(0);
    // The switch still does the same thing.
    expect(pale.dome).toBe(dark.dome);
  });

  it('clinical theme does not change emitter or glow ramps', () => {
    const base = {
      effectiveNight: 1,
      rain: 0,
      headlightsOn: true,
      domeLightOn: true,
    };
    expect(cabinEmitterTargets({ ...base, clinical: true })).toEqual(
      cabinEmitterTargets(base),
    );
    expect(dialHaloLevel({ ...base, clinical: true })).toBe(dialHaloLevel(base));
    expect(domeGlowLevel({ ...base, clinical: true })).toBe(
      domeGlowLevel(base),
    );
  });

  it('ring halos rise with the night and stay well under the ring that throws them', () => {
    const at = (effectiveNight: number) =>
      dialHaloLevel({ effectiveNight, rain: 0, headlightsOn: true, domeLightOn: false }) * GLOW_GAIN;
    expect(at(0.5)).toBeGreaterThan(at(0));
    expect(at(1)).toBeGreaterThan(at(0.5));
    expect(at(1)).toBeLessThan(CLUSTER_RING_GLOW * cabinGlowScale(1, true, 0) * 0.25);
  });

  it('keeps gauge dials and needles near-dark by day and brightest at night', () => {
    const still = { rpmFrac: 0, breathe: 0, headlightsOn: false };
    const day = { ...still, effectiveNight: 0 };
    const night = { ...still, effectiveNight: 1 };

    expect(gaugeDialGlow(day)).toBeLessThan(0.1);
    expect(gaugeNeedleGlow(day)).toBeLessThan(0.2);
    expect(gaugeDialGlow(night)).toBeGreaterThan(0.65);
    expect(gaugeNeedleGlow(night)).toBeGreaterThan(0.8);
    // The needle is the sharpest thing in the cluster at either extreme.
    expect(gaugeNeedleGlow(night)).toBeGreaterThan(gaugeDialGlow(night));
    expect(gaugeNeedleGlow(day)).toBeGreaterThan(gaugeDialGlow(day));
  });

  it('adds the headlight backlight bump only at night, and lifts with revs', () => {
    const base = { effectiveNight: 0, rpmFrac: 0, breathe: 0 };
    expect(gaugeDialGlow({ ...base, headlightsOn: true })).toBeCloseTo(
      gaugeDialGlow({ ...base, headlightsOn: false }),
      5,
    );
    expect(gaugeNeedleGlow({ ...base, headlightsOn: true })).toBeCloseTo(
      gaugeNeedleGlow({ ...base, headlightsOn: false }),
      5,
    );

    const night = { ...base, effectiveNight: 1 };
    expect(gaugeDialGlow({ ...night, headlightsOn: true })).toBeGreaterThan(
      gaugeDialGlow({ ...night, headlightsOn: false }),
    );
    expect(gaugeNeedleGlow({ ...night, headlightsOn: true })).toBeGreaterThan(
      gaugeNeedleGlow({ ...night, headlightsOn: false }),
    );
    expect(gaugeNeedleGlow({ ...night, headlightsOn: false, rpmFrac: 1 })).toBeGreaterThan(
      gaugeNeedleGlow({ ...night, headlightsOn: false }),
    );
  });

  it('clamps gauge glow inputs so out-of-range night/rpm cannot blow out the cluster', () => {
    const hot = { effectiveNight: 4, rpmFrac: 3, breathe: 0, headlightsOn: true };
    const max = { effectiveNight: 1, rpmFrac: 1, breathe: 0, headlightsOn: true };
    expect(gaugeDialGlow(hot)).toBeCloseTo(gaugeDialGlow(max), 5);
    expect(gaugeNeedleGlow(hot)).toBeCloseTo(gaugeNeedleGlow(max), 5);
  });

  it('drives both dash screens from the same night factor with clamped ramps', () => {
    // Day floors: readable, not glowing.
    expect(centerDisplayGlowFromNight(0)).toBeCloseTo(0.24, 5);
    expect(locationPanelGlowFromNight(0)).toBeCloseTo(0.6, 5);
    // Full night: brighter, VFD hotter than the LCD.
    expect(centerDisplayGlowFromNight(1)).toBeCloseTo(0.66, 5);
    expect(locationPanelGlowFromNight(1)).toBeCloseTo(1.2, 5);
    expect(locationPanelGlowFromNight(1)).toBeGreaterThan(centerDisplayGlowFromNight(1));
    // Infotainment screen agrees with the shared center-display emitter ramp.
    const emit = cabinEmitterTargets({
      effectiveNight: 1,
      rain: 0,
      headlightsOn: false,
      domeLightOn: false,
    });
    expect(centerDisplayGlowFromNight(1)).toBeCloseTo(emit.centerDisplay, 5);
    // Out-of-range preset values cannot blow out the screens.
    expect(centerDisplayGlowFromNight(4)).toBeCloseTo(centerDisplayGlowFromNight(1), 5);
    expect(centerDisplayGlowFromNight(-2)).toBeCloseTo(centerDisplayGlowFromNight(0), 5);
    expect(locationPanelGlowFromNight(4)).toBeCloseTo(locationPanelGlowFromNight(1), 5);
    expect(locationPanelGlowFromNight(-2)).toBeCloseTo(locationPanelGlowFromNight(0), 5);
  });

  it('keeps content maps white and the dash spill warm, not an accent flood', () => {
    const luma = (hex: number) => {
      const channel = (c: number) => {
        const s = c / 255;
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      const r = (hex >> 16) & 255;
      const g = (hex >> 8) & 255;
      const b = hex & 255;
      return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
    };
    expect(CONTENT_MAP_EMISSIVE).toBe(0xffffff);
    expect(luma(CLUSTER_WELL_EMISSIVE)).toBeLessThan(0.02);
    expect(luma(DISPLAY_HOUSING_EMISSIVE)).toBeLessThan(0.02);
    expect(luma(DASH_SPILL_COLOR)).toBeGreaterThan(0.6);
    const r = (DASH_SPILL_COLOR >> 16) & 255;
    const g = (DASH_SPILL_COLOR >> 8) & 255;
    const b = DASH_SPILL_COLOR & 255;
    expect(r).toBeGreaterThan(b + 20);
    expect(g).toBeGreaterThan(b);
  });

  it('rain cuts the sun by at most 75% and clamps out-of-range rain', () => {
    expect(sunIntensityUnderWeather(1.55, 0, 0)).toBeCloseTo(1.55);
    expect(sunIntensityUnderWeather(1.55, 1, 0)).toBeCloseTo(1.55 * 0.25);
    expect(sunIntensityUnderWeather(1.55, 2, 0)).toBeCloseTo(1.55 * 0.25);
    expect(sunIntensityUnderWeather(1.55, -1, 0)).toBeCloseTo(1.55);
  });

  it.each([0, 0.5, 1])('fades direct sun to zero through the night ramp at rain=%s', (rain) => {
    const day = 1.55 * (1 - rain * 0.75);
    for (const night of [0, 0.25, 0.5, 0.75, 1]) {
      expect(sunIntensityUnderWeather(1.55, rain, night)).toBeCloseTo(day * (1 - night), 6);
    }
    expect(sunIntensityUnderWeather(1.55, rain, 1)).toBe(0);
  });

  it('clamps night without adding sun below the horizon or inverting the light', () => {
    expect(sunIntensityUnderWeather(1.55, 0, -1)).toBe(1.55);
    expect(sunIntensityUnderWeather(1.55, 0, 2)).toBe(0);
    for (const night of [0, 0.5, 1]) {
      expect(sunIntensityUnderWeather(0, 0, night)).toBe(0);
    }
  });

  it('sun side: low sun off one window takes a side, noon / ahead / below horizon do not', () => {
    // Bearing is car-relative: +π/2 = passenger (right) window.
    expect(sunSideFromBearing(Math.PI / 2, 10 * DEG)).toBeGreaterThan(0.9);
    expect(sunSideFromBearing(-Math.PI / 2, 10 * DEG)).toBeLessThan(-0.9);
    expect(sunSideFromBearing(0, 10 * DEG)).toBeCloseTo(0, 6);
    expect(sunSideFromBearing(Math.PI, 10 * DEG)).toBeCloseTo(0, 6);
    // High sun pours in evenly; the side term fades with cos²(altitude).
    expect(Math.abs(sunSideFromBearing(Math.PI / 2, 80 * DEG))).toBeLessThan(0.05);
    expect(sunSideFromBearing(Math.PI / 2, 45 * DEG)).toBeCloseTo(0.5, 6);
    // No direct sun below the horizon, whatever the bearing.
    expect(sunSideFromBearing(Math.PI / 2, -5 * DEG)).toBe(0);
    expect(sunSideFromBearing(Math.PI / 2, 0)).toBe(0);
  });

  it('window fill balance moves daylight to the sun side without adding any', () => {
    const even = windowFillBalance(0, 0);
    expect(even).toEqual({ left: 1, right: 1 });

    const right = windowFillBalance(1, 0);
    expect(right.right).toBeGreaterThan(right.left);
    expect(right.right).toBeLessThanOrEqual(1.6);
    expect(right.left).toBeGreaterThanOrEqual(0.4);
    expect((right.left + right.right) / 2).toBeCloseTo(1, 6);

    const left = windowFillBalance(-1, 0);
    expect(left.left).toBe(right.right);
    expect(left.right).toBe(right.left);

    // Overcast diffuses the skylight: the split flattens back toward even.
    const overcast = windowFillBalance(1, 1);
    expect(overcast).toEqual({ left: 1, right: 1 });
    const drizzle = windowFillBalance(1, 0.5);
    expect(drizzle.right - drizzle.left).toBeCloseTo((right.right - right.left) / 2, 6);

    // Out-of-range inputs clamp instead of inverting a window.
    expect(windowFillBalance(5, 0)).toEqual(windowFillBalance(1, 0));
    expect(windowFillBalance(0, -1)).toEqual(windowFillBalance(0, 0));
  });

  it('day window fills follow the sun side; night fills and the rest of the rig ignore it', () => {
    const base = { effectiveNight: 0, rain: 0, headlightsOn: false, domeLightOn: false };
    const even = cabinFillTargets(base);
    const sunRight = cabinFillTargets({ ...base, sunSide: 1 });
    const sunLeft = cabinFillTargets({ ...base, sunSide: -1 });

    expect(sunRight.rightWindow).toBeGreaterThan(even.rightWindow);
    expect(sunRight.leftWindow).toBeLessThan(even.leftWindow);
    expect(sunLeft.leftWindow).toBeGreaterThan(even.leftWindow);
    expect(sunLeft.rightWindow).toBeLessThan(even.rightWindow);
    // Sun off the passenger window flips the driver-side bias of the base fills.
    expect(sunRight.rightWindow).toBeGreaterThan(sunRight.leftWindow);
    // Omitted sunSide is the balanced rig.
    expect(cabinFillTargets({ ...base, sunSide: 0 })).toEqual(even);

    // Only the window fills move.
    for (const key of ['hemi', 'ambient', 'overhead', 'bounce', 'dash', 'dome', 'headlights'] as const) {
      expect(sunRight[key]).toBe(even[key]);
      expect(sunLeft[key]).toBe(even[key]);
    }

    // At night the day term is gone, so the streetlight hint stays flat.
    const night = { ...base, effectiveNight: 1 };
    expect(cabinFillTargets({ ...night, sunSide: 1 })).toEqual(cabinFillTargets(night));
  });
});

describe('headlight look pass', () => {
  it('headlight spot is a trace by day, full at night, 0 when off', () => {
    expect(headlightsSpotIntensity(false, 1)).toBe(0);
    expect(headlightsSpotIntensity(true, 1)).toBeCloseTo(0.2, 6);
    expect(headlightsSpotIntensity(true, 0)).toBeLessThan(0.06);
    expect(headlightsSpotIntensity(true, 0)).toBeGreaterThan(0);
    expect(headlightsSpotIntensity(true, 5)).toBeCloseTo(0.2, 6);
  });

  it('wet road throws headlight bounce back at night, not ambient', () => {
    const base = { effectiveNight: 1, rain: 1, domeLightOn: false };
    const off = cabinFillTargets({ ...base, headlightsOn: false });
    const on = cabinFillTargets({ ...base, headlightsOn: true });
    const dryOn = cabinFillTargets({ ...base, rain: 0, headlightsOn: true });
    expect(on.bounce - off.bounce).toBeGreaterThan(dryOn.bounce);
    expect(on.ambient).toBeCloseTo(off.ambient, 6);
    expect(on.bounce).toBeLessThan(0.25);
  });
});

describe('overcast tint', () => {
  const GOLDEN = [1, 0.57, 0.27] as const;
  const NIGHT_SKY = [0.04, 0.07, 0.17] as const;
  const spread = (c: readonly number[]) => Math.max(...c) - Math.min(...c);

  it('rain 0 leaves the tint untouched', () => {
    expect(overcastTintMix(0)).toBe(0);
    expect(overcastTint(GOLDEN, 0)).toEqual([...GOLDEN]);
  });

  it('rain greys golden hour monotonically but keeps a trace of warmth', () => {
    let prev = spread(GOLDEN);
    for (const rain of [0.25, 0.5, 0.75, 1]) {
      const c = overcastTint(GOLDEN, rain);
      expect(spread(c)).toBeLessThan(prev);
      prev = spread(c);
    }
    const downpour = overcastTint(GOLDEN, 1);
    expect(downpour[0]).toBeGreaterThan(downpour[2]);
  });

  it('never brightens: a rainy night stays under the clear-night floor', () => {
    for (const base of [GOLDEN, NIGHT_SKY, [1, 0.96, 0.88] as const]) {
      for (const rain of [0.3, 1, 5]) {
        expect(linearLuminance(overcastTint(base, rain))).toBeLessThanOrEqual(linearLuminance(base) + 1e-9);
      }
    }
  });

  it('clamps out-of-range rain', () => {
    expect(overcastTintMix(-1)).toBe(0);
    expect(overcastTintMix(3)).toBe(overcastTintMix(1));
  });
});

describe('variant plugin fill', () => {
  it('is full by day, gone at full night, and never rises with night', () => {
    expect(variantFillScale(0)).toBe(1);
    expect(variantFillScale(1)).toBe(0);
    expect(variantFillScale(-1)).toBe(1);
    expect(variantFillScale(2)).toBe(0);
    for (let n = 0; n < 1; n += 0.1) {
      expect(variantFillScale(n + 0.1)).toBeLessThanOrEqual(variantFillScale(n));
    }
  });
});

describe('sun shafts', () => {
  it('exist only while the sun is low', () => {
    expect(sunShaftOpacity(-0.2, 0)).toBe(0);
    expect(sunShaftOpacity(0.02, 0)).toBe(0);
    expect(sunShaftOpacity(0.6, 0)).toBe(0);
    expect(sunShaftOpacity(0.08, 0)).toBeGreaterThan(0.02);
  });

  it('never add more light than the dark dash behind them reflects', () => {
    // Two overlapping cards, 0.9 at the texture's brightest, over a dash at ~0.08 linear.
    for (let alt = 0; alt < 1; alt += 0.02) {
      expect(2 * 0.9 * sunShaftOpacity(alt, 0)).toBeLessThan(0.08);
    }
  });

  it('fade out in rain', () => {
    expect(sunShaftOpacity(0.08, 1)).toBeLessThan(sunShaftOpacity(0.08, 0) * 0.2);
    expect(sunShaftOpacity(0.08, 5)).toBe(sunShaftOpacity(0.08, 1));
  });

  it('keeps the gauge rings the brighter of the two accent outlines at any night factor', () => {
    for (const night of [0, 0.5, 1]) {
      const scale = cabinGlowScale(night, true, 0);
      expect(CLUSTER_RING_GLOW * scale).toBeGreaterThan(DISPLAY_FRAME_GLOW * scale * 1.5);
    }
  });
});

describe('cabin sun altitude', () => {
  it('leaves a sun above the horizon alone, whatever the night slider says', () => {
    expect(cabinSunAltitude(0.6, 0)).toBe(0.6);
    expect(cabinSunAltitude(0.6, 1)).toBe(0.6);
  });

  it('is as dark as the road, never darker', () => {
    for (const night of [0, 0.3, 0.6, 1]) {
      expect(sunNightFactorFromAltitude(cabinSunAltitude(-1.047, night))).toBeCloseTo(night, 6);
    }
    // A sun only just down does not become a deeper one because the slider is up.
    expect(cabinSunAltitude(-0.05, 1)).toBe(-0.05);
    expect(cabinSunAltitude(-1, 5)).toBe(cabinSunAltitude(-1, 1));
  });
});

describe('sky grade', () => {
  const DAY = 0.785;
  /** What a grade makes of one linear texel. */
  const apply = ({ keep, add }: ReturnType<typeof skyGrade>, rgb: readonly [number, number, number]) => {
    const lum = linearLuminance(rgb);
    return rgb.map((c, i) => c * keep + lum * add[i]!) as [number, number, number];
  };
  const saturation = (rgb: readonly number[]) => (Math.max(...rgb) - Math.min(...rgb)) / Math.max(...rgb);
  const NOON_BLUE = [0.2, 0.36, 0.72] as const;

  it('leaves the photo untouched on a clear day', () => {
    expect(skyGrade({ sunAltitude: DAY, effectiveNight: 0, rain: 0 })).toEqual(NEUTRAL_SKY_GRADE);
  });

  it('turns the pale horizon gold and mutes the deep sky while the sun is low', () => {
    expect(goldenHourFactor(0)).toBe(1);
    expect(goldenHourFactor(DAY)).toBe(0);
    for (const sunAltitude of [0.052, -0.02]) {
      const golden = skyGrade({ sunAltitude, effectiveNight: 0.1, rain: 0 });
      const horizon = apply(golden, [0.55, 0.65, 0.8]);
      expect(horizon[0]).toBeGreaterThan(horizon[2]);
      expect(saturation(apply(golden, NOON_BLUE))).toBeLessThan(saturation(NOON_BLUE) * 0.5);
    }
  });

  it('takes colour out at night but stays cool, and keeps no gold at full night', () => {
    const night = apply(skyGrade({ sunAltitude: -1, effectiveNight: 1, rain: 0 }), NOON_BLUE);
    expect(saturation(night)).toBeLessThan(saturation(NOON_BLUE));
    expect(night[2]).toBeGreaterThan(night[0]);
    expect(skyGrade({ sunAltitude: 0, effectiveNight: 1, rain: 0 }))
      .toEqual(skyGrade({ sunAltitude: DAY, effectiveNight: 1, rain: 0 }));
  });

  it('greys with rain at any hour', () => {
    for (const [sunAltitude, effectiveNight] of [[DAY, 0], [0.052, 0.1], [-1, 1]] as const) {
      const dry = saturation(apply(skyGrade({ sunAltitude, effectiveNight, rain: 0 }), NOON_BLUE));
      const wet = saturation(apply(skyGrade({ sunAltitude, effectiveNight, rain: 1 }), NOON_BLUE));
      expect(wet).toBeLessThan(dry * 0.7);
    }
  });

  it('moves colour, not brightness: the IBL ramp owns the level', () => {
    for (const sunAltitude of [DAY, 0.2, 0, -0.1, -1]) {
      for (const effectiveNight of [0, 0.5, 1]) {
        for (const rain of [0, 0.5, 1]) {
          const out = apply(skyGrade({ sunAltitude, effectiveNight, rain }), NOON_BLUE);
          expect(linearLuminance(out) / linearLuminance(NOON_BLUE)).toBeGreaterThan(0.97);
          expect(linearLuminance(out) / linearLuminance(NOON_BLUE)).toBeLessThan(1.03);
        }
      }
    }
  });
});
