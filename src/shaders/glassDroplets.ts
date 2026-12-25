/**
 * The drops standing on the windshield: one pattern for every path that draws
 * them. The WebGPU cabin's portal and decal build it in TSL (`dropletField` in
 * `car/interior/cabinPortalMaterial.ts`); the WebGL cabin's decal interpolates
 * these numbers into its GLSL (`windowWeatherOverlay.ts`).
 *
 * Each layer is a jittered grid with one drop per cell. A drop fades in, slides
 * slowly down, fades out, and comes back somewhere else in its cell.
 */
export interface DropletLayer {
    /** Cells per glass height. */
    scale: number;
    seed: number;
    /** Share of cells holding a drop: `min(rain * gain, 1) * max`. */
    coverageGain: number;
    coverageMax: number;
    /** Drop radius range, in cells. */
    radiusMin: number;
    radiusMax: number;
    /** Drop lifetimes per second. */
    rate: number;
}

export const FINE_DROPS: DropletLayer = {
    scale: 14, seed: 0, coverageGain: 1.4, coverageMax: 0.8, radiusMin: 0.1, radiusMax: 0.2, rate: 0.09,
};
export const LARGE_DROPS: DropletLayer = {
    scale: 5, seed: 7, coverageGain: 0.55, coverageMax: 1, radiusMin: 0.14, radiusMax: 0.22, rate: 0.05,
};

/** How a drop is lit, with offsets in drop radii (+y up the glass). */
export const DROPLET_SHADE = {
    /** The rim takes this share of the light off, ramping in over `rimEdges`. */
    rim: 0.45,
    rimEdges: [0.55, 1.0],
    /** A window-shaped glint, upper left. */
    glint: 0.5,
    glintCentre: [-0.35, 0.4],
    glintRadius: 0.32,
    /**
     * Decal only. A drop is an inverting lens, so its top shows the dark ground.
     * The portal samples that from the road; the decal can only shade it.
     */
    top: 0.22,
    topEdges: [-0.6, 0.8],
} as const;
