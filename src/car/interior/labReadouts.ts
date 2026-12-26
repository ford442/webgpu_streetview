import * as THREE from 'three';

/** One monitor in texels, the aspect of its screen (0.374 x 0.109 m). */
const W = 512;
const H = 150;
const SCREENS = 2;

/** Emission-line positions (fraction of the axis), heights (0-1) and widths for the spectrum. */
const SPECTRUM_LINES = [
    [0.12, 0.35, 0.012], [0.21, 0.8, 0.008], [0.34, 0.5, 0.016], [0.47, 1, 0.007],
    [0.55, 0.28, 0.02], [0.71, 0.66, 0.01], [0.86, 0.42, 0.014],
] as const;

function strokeTrace(ctx: CanvasRenderingContext2D, x0: number, width: number, y: (t: number) => number): void {
    ctx.beginPath();
    for (let px = 0; px <= width; px += 2) {
        const at = y(px / width);
        if (px === 0) ctx.moveTo(x0, at);
        else ctx.lineTo(x0 + px, at);
    }
    ctx.stroke();
}

/**
 * The science lab's two dash monitors, side by side on one sheet: an emission
 * spectrum and a three-channel recorder. Still pictures, painted once, so they
 * cost nothing per frame and have nothing to hold still under reduced motion.
 * Thin lines on near-black: lit content, under the cluster in total light.
 */
export function paintLabReadouts(accent: string): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = W * SCREENS;
    canvas.height = H;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#04090b';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const left = 20;
    const right = W - 20;
    const top = 40;
    const bottom = H - 18;
    const titles = ['EMISSION  nm', 'RECORDER  ch 1-3'];
    for (let s = 0; s < SCREENS; s++) {
        const ox = s * W;
        ctx.strokeStyle = 'rgba(150,190,200,0.16)';
        ctx.lineWidth = 1;
        for (let g = 0; g <= 8; g++) {
            const x = ox + left + ((right - left) * g) / 8;
            ctx.beginPath();
            ctx.moveTo(x, top);
            ctx.lineTo(x, bottom);
            ctx.stroke();
        }
        ctx.beginPath();
        ctx.moveTo(ox + left, bottom);
        ctx.lineTo(ox + right, bottom);
        ctx.stroke();
        ctx.fillStyle = 'rgba(200,215,220,0.7)';
        ctx.font = 'bold 18px "Courier New", monospace';
        ctx.textBaseline = 'middle';
        ctx.fillText(titles[s]!, ox + left, 22);
    }

    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    strokeTrace(ctx, left, right - left, (t) => {
        let level = 0.04;
        for (const [at, height, width] of SPECTRUM_LINES) level += height * Math.exp(-(((t - at) / width) ** 2));
        return bottom - Math.min(1, level) * (bottom - top);
    });
    const row = (bottom - top) / 3;
    const channels = [
        (t: number) => Math.sin(t * 62) * 0.32,
        (t: number) => Math.sin(t * 24) * Math.sin(t * 95) * 0.4,
        (t: number) => (Math.sin(t * 40) > 0.2 ? -0.3 : 0.3),
    ];
    channels.forEach((wave, c) => {
        ctx.globalAlpha = c === 0 ? 1 : 0.7;
        strokeTrace(ctx, W + left, right - left, (t) => top + row * (c + 0.5) + wave(t) * row);
    });
    ctx.globalAlpha = 1;

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    return texture;
}

/** Show screen `index` of the sheet on a plane. */
export function setReadoutUv(plane: THREE.PlaneGeometry, index: number): void {
    const uv = plane.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setX(i, (index + uv.getX(i)) / SCREENS);
}
