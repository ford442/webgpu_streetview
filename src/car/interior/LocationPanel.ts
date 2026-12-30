import * as THREE from 'three';
import { formatElevation } from '../../services/geo/elevation';
import { type PanoLocationInfo, headingToCompass } from '../../services/maps/panoLocation';
import { CONTENT_MAP_EMISSIVE, SCREEN_ROUGHNESS, locationPanelGlowFromNight } from './cabinLightingRamps';
import { LOCATION_PANEL } from './centerStackLayout';

/**
 * LocationPanel
 *
 * A CanvasTexture dash panel (512×256) rendering the panorama's location:
 * road/area name, lat/lng, elevation, compass heading, and capture date, in a VFD
 * (vacuum-fluorescent-display) style to match the instrument cluster.
 *
 * Texture uploads are gated: the canvas is only redrawn (and `needsUpdate`
 * flipped) when the displayed content actually changes — the live compass
 * updates only when the heading crosses into a new 8-point sector, and the
 * location fields only change on a pano hop.
 */
export class LocationPanel {
  readonly mesh: THREE.Mesh;

  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private texture: THREE.CanvasTexture;
  private material: THREE.MeshStandardMaterial;
  private accent: string;

  private info: PanoLocationInfo | null = null;
  private elevationM: number | null = null;
  private compass = 'N';
  private headingDeg = 0;
  /** Hash of the currently-rendered content, used to gate redraws/uploads. */
  private renderedKey = '';

  constructor(accentColor: string, gpuProfileName: string) {
    this.accent = accentColor || '#00ffcc';

    this.canvas = document.createElement('canvas');
    this.canvas.width = 512;
    this.canvas.height = 256;
    this.ctx = this.canvas.getContext('2d', { alpha: true })!;

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.anisotropy = gpuProfileName === 'high' ? 8 : 4;
    this.texture.generateMipmaps = true;
    this.texture.colorSpace = THREE.SRGBColorSpace;

    // VFD glyphs are painted in the accent colour. White emissive lets that
    // paint through; an accent emissive would multiply it a second time.
    this.material = new THREE.MeshStandardMaterial({
      map: this.texture,
      emissive: new THREE.Color(CONTENT_MAP_EMISSIVE),
      emissiveIntensity: 0.6,
      emissiveMap: this.texture,
      roughness: SCREEN_ROUGHNESS,
      metalness: 0.15,
    });

    // 2:1 plane to match the 512×256 texture, flush with the face of its trim frame
    // (CarInteriorDashboardBuilder). Opaque: a screen hides what is behind it.
    const geo = new THREE.PlaneGeometry(LOCATION_PANEL.w, LOCATION_PANEL.h);
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.name = 'locationPanel';
    this.mesh.position.set(LOCATION_PANEL.x, LOCATION_PANEL.y, -0.729);

    this.render(true);
  }

  /** Update the per-pano location fields (road/area, coords, date). */
  setLocation(info: PanoLocationInfo | null): void {
    this.info = info;
    this.render();
  }

  /** Ground elevation in metres; null shows a placeholder. */
  setElevation(metres: number | null): void {
    this.elevationM = metres;
    this.render();
  }

  /** Update the live compass; only redraws when the 8-point sector changes. */
  setHeading(heading: number): void {
    this.headingDeg = ((heading % 360) + 360) % 360;
    const sector = headingToCompass(this.headingDeg);
    if (sector !== this.compass) {
      this.compass = sector;
      this.render();
    }
  }

  getMaterial(): THREE.MeshStandardMaterial {
    return this.material;
  }

  /** Boost the VFD glow after dark (0 = day baseline, 1 = full night). */
  setNightGlow(night: number): void {
    this.material.emissiveIntensity = locationPanelGlowFromNight(night);
  }

  private contentKey(): string {
    const i = this.info;
    return [
      i?.description ?? '',
      i?.lat != null ? i.lat.toFixed(5) : '',
      i?.lng != null ? i.lng.toFixed(5) : '',
      i?.captureDate ?? '',
      formatElevation(this.elevationM),
      this.compass,
      Math.round(this.headingDeg),
    ].join('|');
  }

  private render(force = false): void {
    const key = this.contentKey();
    if (!force && key === this.renderedKey) return;
    this.renderedKey = key;

    const ctx = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const accent = this.accent;

    // VFD background + faint dot grid
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#06080c';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255,255,255,0.02)';
    for (let y = 14; y < H - 6; y += 8) {
      for (let x = 14; x < W - 6; x += 8) {
        ctx.fillRect(x, y, 1, 1);
      }
    }

    // Bezel
    ctx.strokeStyle = '#20242e';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, W - 8, H - 8);
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    ctx.strokeRect(9, 9, W - 18, H - 18);

    const i = this.info;
    const road = i?.description || null;
    const coords =
      i?.lat != null && i?.lng != null
        ? `${i.lat.toFixed(5)}, ${i.lng.toFixed(5)}`
        : null;
    const date = i?.captureDate || null;

    const label = (text: string, x: number, y: number) => {
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.font = '600 15px "SF Mono", "Consolas", monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(text, x, y);
    };

    const glow = (
      text: string,
      x: number,
      y: number,
      size: number,
      align: CanvasTextAlign = 'left'
    ) => {
      ctx.textAlign = align;
      ctx.textBaseline = 'alphabetic';
      ctx.font = `700 ${size}px "SF Mono", "Consolas", monospace`;
      ctx.shadowColor = accent;
      ctx.shadowBlur = 12;
      ctx.fillStyle = accent;
      ctx.fillText(text, x, y);
      ctx.shadowBlur = 0;
    };

    // Row 1 — road / area name (truncated to fit)
    label('LOCATION', 26, 46);
    glow(this.fit(road ?? '— NO SIGNAL —', 30, '700 30px monospace'), 26, 84, 30);

    // Row 2 — coordinates (left) + elevation (right)
    label('COORD', 26, 132);
    glow(coords ?? '—', 26, 168, 26);

    label('ELEV', W - 190, 132);
    glow(formatElevation(this.elevationM), W - 26, 168, 26, 'right');

    // Row 3 — heading (left) + capture date (right)
    label('HEADING', 26, 206);
    glow(`${this.compass}  ${Math.round(this.headingDeg)}°`, 26, 236, 26);

    label('CAPTURED', W - 190, 206);
    glow(date ?? '—', W - 26, 236, 26, 'right');

    this.texture.needsUpdate = true;
  }

  /** Trim a string until it fits the panel width at the given font. */
  private fit(text: string, _size: number, font: string): string {
    const ctx = this.ctx;
    ctx.font = font;
    const maxW = this.canvas.width - 52;
    if (ctx.measureText(text).width <= maxW) return text;
    let t = text;
    while (t.length > 1 && ctx.measureText(t + '…').width > maxW) {
      t = t.slice(0, -1);
    }
    return t + '…';
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.texture.dispose();
    this.material.dispose();
  }
}
