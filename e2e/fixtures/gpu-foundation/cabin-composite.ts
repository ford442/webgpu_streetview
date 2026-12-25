/**
 * What `CabinCompositePass` puts on screen for cabin texels of known colour and
 * coverage. Each case writes the texel three's output pass leaves for a layer of
 * linear colour `c` at coverage `a` — `encode(c * a)` — over a road that is
 * already encoded, and reports the pixel next to the one the WebGL cabin
 * (encode per fragment, then blend) would give: `encode(c) * a + road * (1 - a)`.
 */
import { CabinCompositePass } from '/src/renderer/cabinComposite';

interface Case { name: string; color: [number, number, number]; a: number }

const CASES: Case[] = [
    { name: 'empty', color: [0, 0, 0], a: 0 },
    { name: 'windshield tint', color: [0.8, 0.85, 0.9], a: 0.08 },
    { name: 'half-covered edge', color: [0.03, 0.03, 0.035], a: 0.5 },
    { name: 'droplet lens', color: [0.25, 0.4, 0.1], a: 0.94 },
    { name: 'opaque dash', color: [0.02, 0.05, 0.6], a: 1 },
];
const ROAD = [150, 190, 235] as const;

const out: Record<string, unknown> = {};
(window as unknown as { __out: unknown }).__out = out;

const encode = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

async function main() {
    const adapter = await navigator.gpu?.requestAdapter();
    if (!adapter) throw new Error('no WebGPU adapter');
    const device = await adapter.requestDevice();
    const uncaptured: string[] = [];
    device.addEventListener('uncapturederror', (e) => uncaptured.push((e as GPUUncapturedErrorEvent).error.message));

    const pass = new CabinCompositePass(device);
    await pass.init('rgba8unorm');

    const results = [];
    for (const { name, color, a } of CASES) {
        const cabin = device.createTexture({
            size: [1, 1], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
        });
        const texel = [...color.map((c) => encode(c * a)), a].map((v) => Math.round(v * 255));
        device.queue.writeTexture({ texture: cabin }, new Uint8Array(texel), {}, [1, 1]);
        pass.setSource({ getTexture: () => cabin });

        const target = device.createTexture({
            size: [1, 1], format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
        });
        const encoder = device.createCommandEncoder();
        encoder.beginRenderPass({
            colorAttachments: [{
                view: target.createView(), loadOp: 'clear', storeOp: 'store',
                clearValue: [ROAD[0] / 255, ROAD[1] / 255, ROAD[2] / 255, 1],
            }],
        }).end();
        pass.encode(encoder, target.createView());
        const read = device.createBuffer({ size: 256, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
        encoder.copyTextureToBuffer({ texture: target }, { buffer: read, bytesPerRow: 256 }, [1, 1]);
        device.queue.submit([encoder.finish()]);
        await read.mapAsync(GPUMapMode.READ);
        const shown = [...new Uint8Array(read.getMappedRange()).slice(0, 3)];
        const expected = color.map((c, i) => encode(c) * a * 255 + ROAD[i]! * (1 - a));
        results.push({ name, shown, expected });
    }
    out.results = results;
    out.uncaptured = uncaptured;
    out.done = true;
}

main().catch((e) => {
    out.fatal = String((e as Error)?.stack ?? e);
    out.done = true;
});
