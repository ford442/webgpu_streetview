import { type SkyGrade } from './cabinLightingRamps';

const DECODE = Float32Array.from({ length: 256 }, (_, i) => {
    const v = i / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
});

/** Linear 0-1 to sRGB 0-255, indexed by `linear * ENCODE_MAX`: fine enough that every byte round-trips. */
const ENCODE_MAX = 8191;
const ENCODE = Uint8ClampedArray.from({ length: ENCODE_MAX + 1 }, (_, i) => {
    const v = i / ENCODE_MAX;
    return Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
});

/** Apply a `SkyGrade` to sRGB-encoded RGBA pixels, in linear light. Alpha is copied. */
export function gradeSkyPixels(source: Uint8ClampedArray, out: Uint8ClampedArray, { keep, add }: SkyGrade): void {
    const encode = (linear: number) => ENCODE[Math.max(0, Math.min(ENCODE_MAX, Math.round(linear * ENCODE_MAX)))]!;
    for (let i = 0; i < source.length; i += 4) {
        const r = DECODE[source[i]!]!;
        const g = DECODE[source[i + 1]!]!;
        const b = DECODE[source[i + 2]!]!;
        // `linearLuminance`, inlined: this runs for every texel of the pano.
        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        out[i] = encode(r * keep + lum * add[0]);
        out[i + 1] = encode(g * keep + lum * add[1]);
        out[i + 2] = encode(b * keep + lum * add[2]);
        out[i + 3] = source[i + 3]!;
    }
}

/**
 * Paints a graded copy of the pano for the IBL filter. Owns one canvas and the
 * decoded pixels of the current pano, so a slider drag reads the photo back once.
 * With nothing to grade the photo itself is returned: a clear day costs nothing.
 */
export class PanoSkyGrader {
    private readFrom: HTMLCanvasElement | null = null;
    private source: ImageData | null = null;
    private canvas: HTMLCanvasElement | null = null;

    public grade(equirect: HTMLCanvasElement, grade: SkyGrade): HTMLCanvasElement {
        if (grade.keep === 1) return equirect;
        if (this.readFrom !== equirect) {
            const from = equirect.getContext('2d');
            if (!from) return equirect;
            this.source = from.getImageData(0, 0, equirect.width, equirect.height);
            this.readFrom = equirect;
        }
        this.canvas ??= document.createElement('canvas');
        const { width, height, data } = this.source!;
        this.canvas.width = width;
        this.canvas.height = height;
        const ctx = this.canvas.getContext('2d');
        if (!ctx) return equirect;
        const image = ctx.createImageData(width, height);
        gradeSkyPixels(data, image.data, grade);
        ctx.putImageData(image, 0, 0);
        return this.canvas;
    }
}
