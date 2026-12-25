// Pass 3 — cabin over road, inside the same command encoder as the weather pass.
//
// The car interior renders into a GPUTexture (three `setOutputRenderTarget`,
// see src/car/interior/cabinFrameTarget.ts) instead of a second canvas the page
// composites in CSS. This draw puts that texture onto the swap chain the weather
// pass just wrote, so cinema clips and snapshots are one composited frame and
// `car/runtime/frameCapture.ts`'s 2D latch is not needed.
//
// The cabin target is cleared to transparent black and drawn with three's
// blending, so its texels are **premultiplied**, and the pipeline's blend state
// is premultiplied source-over (`one`, `one-minus-src-alpha`).
//
// They are premultiplied in *linear* light, though: three blends the scene in a
// linear target and sRGB-encodes the finished frame, so a texel holds
// `encode(colour * a)`, while the swap chain (already encoded) needs
// `encode(colour) * a`. The curve is steep near black, so the difference is
// large exactly where the cabin is thinnest: an 8% windshield tint came out as a
// veil that bleached the daytime sky. `coverageEncoded` puts the coverage back
// outside the curve. `?cabin=webgl` encodes per fragment, before blending, and
// always looked like this.
//
// Cabin and swap chain can differ in size (the cabin renders at whatever device
// pixel ratio the performance profile allows), so the UV comes from the
// fullscreen triangle rather than from either texture's dimensions, and the
// sampler filters the difference.

@group(0) @binding(0) var cabinTex: texture_2d<f32>;
@group(0) @binding(1) var cabinSampler: sampler;

// The part of the cabin texture this draw shows (#331): the whole of it, or —
// for a stereo cabin drawn eye by eye — one half. offset + uv * scale; the
// whole texture is (0, 0, 1, 1), which leaves the UV exactly as it was.
struct CabinRect {
    offset: vec2<f32>,
    scale: vec2<f32>,
};
@group(0) @binding(2) var<uniform> rect: CabinRect;

struct VertexOutput {
    @builtin(position) position: vec4<f32>,
    @location(0) uv: vec2<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) vertexIndex: u32) -> VertexOutput {
    var pos = vec2<f32>(0.0, 0.0);
    switch(vertexIndex) {
        case 0u: { pos = vec2<f32>(-1.0, -1.0); }
        case 1u: { pos = vec2<f32>( 3.0, -1.0); }
        case 2u: { pos = vec2<f32>(-1.0,  3.0); }
        default: {}
    }
    var out: VertexOutput;
    out.position = vec4<f32>(pos, 0.0, 1.0);
    // NDC is y-up, the render target is y-down — flip v, same convention the
    // road passes use when they divide `fragCoord` by the texture size.
    out.uv = vec2<f32>((pos.x + 1.0) * 0.5, (1.0 - pos.y) * 0.5);
    return out;
}

fn srgbToLinear(c: vec3<f32>) -> vec3<f32> {
    return select(pow((c + 0.055) / 1.055, vec3<f32>(2.4)), c / 12.92, c <= vec3<f32>(0.04045));
}

fn linearToSrgb(c: vec3<f32>) -> vec3<f32> {
    return select(1.055 * pow(c, vec3<f32>(1.0 / 2.4)) - 0.055, c * 12.92, c <= vec3<f32>(0.0031308));
}

// encode(colour * a) -> encode(colour) * a. Opaque and empty texels pass
// through untouched, which is nearly every pixel of a cabin frame.
fn coverageEncoded(texel: vec4<f32>) -> vec4<f32> {
    if (texel.a <= 0.0 || texel.a >= 1.0) {
        return texel;
    }
    return vec4<f32>(linearToSrgb(srgbToLinear(texel.rgb) / texel.a) * texel.a, texel.a);
}

@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
    return coverageEncoded(textureSampleLevel(cabinTex, cabinSampler, rect.offset + in.uv * rect.scale, 0.0));
}
