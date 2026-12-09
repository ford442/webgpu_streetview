import { describe, expect, it } from 'vitest';
import { applyTheme, clusterAmbientGlow, darkTheme } from './theme';
import { VEHICLE_LIST, vehicleGlowColor } from './VehicleManager';

describe('applyTheme accent override', () => {
  it('keeps dark glass and applies science-lab teal to --accent', () => {
    const style = applyTheme(darkTheme, { accent: '#00BCD4' }) as Record<string, string>;
    expect(style['--bg-glass']).toBe(darkTheme['--bg-glass']);
    expect(style['--accent']).toBe('#00BCD4');
    expect(style['--color-primary']).toBe('#00BCD4');
    expect(style['--color-glow']).toBe('rgba(0, 188, 212, 0.28)');
    expect(style['--accent-hover']).toBe('rgba(0, 188, 212, 0.3)');
    expect(style['--accent-active']).toBe('rgba(0, 188, 212, 0.45)');
  });

  it('does not change accent when no override is passed', () => {
    const style = applyTheme(darkTheme, {}) as Record<string, string>;
    expect(style['--accent']).toBe(darkTheme['--accent']);
    expect(style['--color-primary']).toBe(darkTheme['--accent']);
  });
});

describe('clusterAmbientGlow', () => {
  it('passes through the day fallback when night is off', () => {
    expect(clusterAmbientGlow('sedan', 0, 'rgba(255,255,255,0)')).toBe('rgba(255,255,255,0)');
  });

  it('uses the sedan cluster green at night, not the environment tint', () => {
    const glow = clusterAmbientGlow('sedan', 1, 'rgba(20,40,100,0.25)');
    expect(glow).toBe('rgba(76, 175, 80, 0.3)');
  });

  it('is drawn in the same colour as the 3D cluster halo for every vehicle', () => {
    for (const config of VEHICLE_LIST) {
      const hex = vehicleGlowColor(config);
      const n = parseInt(hex.slice(1), 16);
      const rgb = `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
      expect(clusterAmbientGlow(config.type, 1, 'x')).toContain(rgb);
    }
  });

  it('keeps Cortianics on its red cluster, not the gold trim accent', () => {
    expect(clusterAmbientGlow('cortianics', 1, 'x')).toContain('220, 32, 28');
  });

  it('falls back to the sedan when no vehicle is set', () => {
    expect(clusterAmbientGlow(undefined, 1, 'x')).toBe(clusterAmbientGlow('sedan', 1, 'x'));
  });

  it('ramps alpha with night and caps it', () => {
    expect(clusterAmbientGlow('sedan', 0.5, 'x')).toBe('rgba(76, 175, 80, 0.2)');
    expect(clusterAmbientGlow('sedan', 5, 'x')).toBe('rgba(76, 175, 80, 0.36)');
  });
});
