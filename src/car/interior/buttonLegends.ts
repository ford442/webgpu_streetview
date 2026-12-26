import * as THREE from 'three';
import { BUTTON_BANK } from './centerStackLayout';
import { LEGEND_EMISSIVE } from './cabinLightingRamps';

/** What each cap of the centre-stack button bank says, by row and column. */
const LEGENDS = [
    ['AUTO', 'A/C', 'MAX', 'SYNC'],
    ['FRT', 'REAR', 'HEAT', 'OFF'],
] as const;

/** One cap in texels, 2:1 like the cap itself. */
const CELL_W = 128;
const CELL_H = 64;

const CAP_COLOR = '#3a3a3a';
const PRINT_COLOR = '#b9b7b0';

function paintSheet(background: string, ink: string): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = CELL_W * BUTTON_BANK.cols;
    canvas.height = CELL_H * BUTTON_BANK.rows;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = ink;
    ctx.font = 'bold 34px "Arial Narrow", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    LEGENDS.forEach((row, r) => row.forEach((label, c) => {
        ctx.fillText(label, (c + 0.5) * CELL_W, (r + 0.5) * CELL_H, CELL_W * 0.8);
    }));
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    return texture;
}

/**
 * The bank's legends twice over: `print` is the cap colour with pale lettering
 * (what daylight shows), `backlight` the same lettering in amber on black, for
 * `emissiveMap`, so at night the letters are lit and the plastic is not.
 */
export function paintButtonLegends(): { print: THREE.CanvasTexture; backlight: THREE.CanvasTexture } {
    return {
        print: paintSheet(CAP_COLOR, PRINT_COLOR),
        backlight: paintSheet('#000000', `#${LEGEND_EMISSIVE.toString(16).padStart(6, '0')}`),
    };
}

/** Point one cap's UVs at its own cell of the legend sheet. */
export function setButtonLegendUv(geometry: THREE.BufferGeometry, row: number, col: number): void {
    const position = geometry.getAttribute('position');
    const uv = geometry.getAttribute('uv') as THREE.BufferAttribute;
    // The chamfer reaches past the cap's nominal size; keep it inside the cell.
    const inCell = (v: number, size: number) => Math.min(0.99, Math.max(0.01, v / size + 0.5));
    for (let i = 0; i < position.count; i++) {
        uv.setXY(
            i,
            (col + inCell(position.getX(i), BUTTON_BANK.w)) / BUTTON_BANK.cols,
            1 - (row + 1 - inCell(position.getY(i), BUTTON_BANK.h)) / BUTTON_BANK.rows,
        );
    }
    uv.needsUpdate = true;
}
