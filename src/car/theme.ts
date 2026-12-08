/**
 * Dashboard Theme – CSS custom-property definitions for day / night / neon modes.
 *
 * Inject the returned object into the style prop of the dashboard root;
 * all descendant CSS-module classes automatically pick up the variables.
 */

import { DEFAULT_VEHICLE, getVehicleConfig, vehicleGlowColor, type VehicleType } from './VehicleManager';

export interface Theme {
  '--bg-primary': string;
  '--bg-glass': string;
  '--ambient-glow': string;
  '--accent': string;
  '--accent-hover': string;
  '--accent-active': string;
  '--text-primary': string;
  '--text-muted': string;
  '--border-color': string;
  '--border-hover': string;
  '--night-intensity': string;
}

export const darkTheme: Theme = {
  '--bg-primary': 'rgba(0,0,0,0.85)',
  '--bg-glass': 'rgba(0,0,0,0.6)',
  '--ambient-glow': 'rgba(70,210,130,0.22)',
  '--accent': '#4CAF50',
  '--accent-hover': 'rgba(76,175,80,0.3)',
  '--accent-active': 'rgba(76,175,80,0.45)',
  '--text-primary': '#fff',
  '--text-muted': 'rgba(255,255,255,0.5)',
  '--border-color': 'rgba(255,255,255,0.1)',
  '--border-hover': 'rgba(76,175,80,0.3)',
  '--night-intensity': '0',
};

/**
 * Merge a base theme with runtime overrides (ambient light colour, night intensity,
 * vehicle accent). Accent hover/active/border tints are derived from the hex.
 */
export function applyTheme(
  base: Theme,
  overrides: {
    ambientLightColor?: string;
    nightIntensity?: number;
    accent?: string;
  }
): React.CSSProperties {
  const glow = overrides.ambientLightColor ?? base['--ambient-glow'];
  const style: Theme & Record<string, string> = {
    ...base,
    '--ambient-glow': glow,
    '--night-intensity': (overrides.nightIntensity ?? 0).toString(),
  };
  const accent = overrides.accent ? normalizeHex(overrides.accent) : base['--accent'];
  if (overrides.accent) {
    style['--accent'] = accent;
    style['--accent-hover'] = hexToRgba(accent, 0.3);
    style['--accent-active'] = hexToRgba(accent, 0.45);
    style['--border-hover'] = hexToRgba(accent, 0.3);
  }
  // HUD controls read --color-primary. Leaving the stylesheet default
  // (#00d4ff) paints a night-cyan wash that the 3D cluster does not have.
  style['--color-primary'] = accent;
  style['--color-glow'] = hexToRgba(accent, 0.28);
  return style as React.CSSProperties;
}

/** Expand #abc / #aabbcc to a canonical 7-char hex. */
function normalizeHex(hex: string): string {
  const h = hex.trim().replace(/^#/, '');
  if (h.length === 3) {
    return `#${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}`.toUpperCase();
  }
  return `#${h}`.toUpperCase();
}

function hexToRgba(hex: string, alpha: number): string {
  const n = parseInt(normalizeHex(hex).slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * HUD glow in the 3D cluster's colour. The halo, ambient strip and this CSS
 * glow all read `vehicleGlowColor`, so the HUD cannot drift from the cabin
 * (the old per-vehicle table had: sedan teal-green over a #4CAF50 cluster,
 * a muted gold over the limo's #FFD700 halo).
 * Day (night < 0.08) keeps the environment fallback so golden-hour/sunset
 * tints still reach the glass; night replaces it with the cluster colour.
 */
export function clusterAmbientGlow(
  vehicle: VehicleType | undefined,
  nightIntensity: number,
  dayFallback: string,
): string {
  if (nightIntensity < 0.08) return dayFallback;
  const alpha = Math.min(0.36, 0.1 + nightIntensity * 0.2);
  return hexToRgba(vehicleGlowColor(getVehicleConfig(vehicle ?? DEFAULT_VEHICLE)), Number(alpha.toFixed(3)));
}
