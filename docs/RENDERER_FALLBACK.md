# Renderer Fallback and Debugging

Street View post-processing has a **WebGPU-required** boot contract:

- `webgpu`: the primary dual-pass renderer in `src/renderer/Renderer.ts` (only live weather path).
- `webgl`: **opt-in only, via `?webgl2=1`**. `src/renderer/webgl/WebGL2FallbackRenderer.ts` runs the SDR GLSL from `weatherReference.glsl.ts`; `createStreetViewRenderer` lazy-imports it only after WebGPU failed *and* the flag is set. `?renderer=webgl` still probes WebGPU only (`webgpuProbe.webglPreferenceDeferred`).

Failed WebGPU boot probe without `?webgl2=1` → **hard-fail**: a red "WebGPU is required … add `?webgl2=1`" banner (`RendererBackendIndicator`). There is never an automatic fallback — WebGPU failures stay visible.

With `?webgl2=1` and a failed WebGPU boot → the WebGL2 renderer runs, a persistent amber banner reads **"WebGL2 fallback active — WebGPU not in use"**, and the same text is `console.warn`ed. It lacks compute weather, LUTs, temporal history, GPU snapshots and the one-frame cabin compositor. If WebGL2 also fails (e.g. the canvas already holds a `webgpu` context), the boot hard-fails as above.

On capable adapters (`webgpuProbe.ok` + the shared Street View `GPUDevice`) the default cabin is `THREE.WebGPURenderer({ device })` and it is **no longer a second canvas**: `src/car/interior/cabinFrameTarget.ts` points that renderer at a `THREE.RenderTarget` via `setOutputRenderTarget`, publishes the target's `GPUTexture` on `src/renderer/cabinOverlayRegistry.ts`, and `src/renderer/cabinComposite.ts` draws it over the swap chain in the road frame's own command encoder (pass 1 → weather → cabin → submit). One `requestDevice`, one `configureCanvasContext`, one presented frame. The cabin canvas stays in the DOM but `visibility: hidden` while the compositor owns the frame — three still owns it and `setSize` / pointer plumbing measure it. `?cabin=webgl` is the escape hatch back to a second WebGL context and its CSS overlay. `?cabin=webgpu` still forces the shared-device path. The cabin must **not** call `configure()` on the panorama canvas (`configureCanvasContext` lives in `deviceInit.ts`, invoked only from `Renderer.ts`). Failed `WebGPURenderer.init()` falls back to the WebGL overlay; Street View weather stays up.

Custom cabin GLSL (`ShaderMaterial`) lives in `src/shaders/` and is the WebGL-hatch path only. Production `src/car/` does not construct `THREE.ShaderMaterial`. The WebGPU cabin loads TSL NodeMaterial twins from `src/car/interior/cabinTslMaterials.ts` with the further-lazy `three/webgpu` chunk (`preloadWebGPUCabinRenderer`). The twins follow the GLSL uniform math (vanity warmth/vignette, rearview glass + true-rear sample, windshield rain/condensation/wipers, cup liquid, dashboard emitter glow). On the WebGPU cabin the windshield's twin is the *fallback* decal; with `clip-distances` it is replaced by the road-sampling portal below. **Known look delta:** none intended; a GPU screenshot compare is a follow-up (this path cannot be visually A/B'd in jsdom). Weather-post ACES owns the road — the WebGPU cabin uses `NoToneMapping` so the overlay is not double-ACES'd. `?hdr=1` / `?p3=1` still go through `configureCanvasContext`; the cabin overlay follows `?p3` as output-referred `display-p3` and does not become an HDR swapchain. Probe: `window.__CABIN_RENDERER_PROBE__` (also mirrored onto `webgpuProbe.cabin`).

On the composited path **cinema clips and snapshots are the presented frame** — no 2D re-composite. `needsCabinOverlayLatch()` (`renderer/cabinComposite.ts`) reads `renderer.isCabinCompositedInFrame()`, and `useAppCapture` / `CinemaOverlay` pass no overlay when it is false.

The 2D latch is still the path for the WebGL hatch and for any frame the compositor is not driving: `car/runtime/frameCapture.ts` publishes the post-`interior.render()` moment (the only frame in which a WebGL drawing buffer is readable — the cabin renderer has no `preserveDrawingBuffer`) and `services/capture/canvasRecorder.ts` latches the cabin there. Road-only stays the automatic fallback whenever car mode is not rendering. See `docs/SHARED_SESSIONS.md` § Cinema capture.

### When the compositor stands down

Any of these leaves the cabin on the CSS overlay + 2D latch, with Street View weather unaffected:

| Condition | Where |
| --- | --- |
| `?cabin=webgl`, or a failed `WebGPURenderer.init()` | `CabinFrameTarget.create` refuses a non-WebGPU cabin |
| three build without `setOutputRenderTarget` | `CabinFrameTarget.create` |
| Backend never exposes a `GPUTexture` for the target | `CabinFrameTarget.endFrame` latches once, restores the canvas |
| `cabin-composite.wgsl` failed to load / compile | `Renderer.init` logs and leaves `cabinComposite` null |
| Car mode off, or cabin has not drawn yet | `CabinCompositePass.isActive()` is false, pass is not encoded |

`window.__CABIN_RENDERER_PROBE__.composited` / `.compositeReason` report which of these is in effect.

Because the cabin no longer has a canvas of its own to animate on, the road loop stops adaptive frame-skipping while it is composited (`shouldRenderHeldFrameThisTick({ cabinComposited })`) — a skipped road frame would otherwise freeze the wipers and gauges too.

### Windshield portal (road HDR through wet glass)

The windshield is still a hole onto the road frame (`transmission: 0`), so `weather-post`'s graded, weathered image shows through it. What the portal changes is the **wet layer drawn on that hole**. With `clip-distances` on the shared device, `WindowWeatherOverlay` builds a `WindshieldPortal` (`car/interior/WindshieldPortal.ts`, shading in `cabinPortalMaterial.ts`) instead of the decal:

- **Droplet lenses.** Two grids of sliding beads. Each bead is a lens: the pixel inside it samples the road's **HDR intermediate** at the inverted, magnified position (bending harder toward the rim), converts it to the road's display look, and adds a dark rim and a specular. Everywhere else the glass stays the hole.
- **Condensation mist.** The decal's tinted film, unchanged.
- **Wet mask** (`windshieldWetMask.ts`). Per-blade wetness along the sweep, *persisted between frames*: a 128×2 R8 texture the wipers wipe and real time re-wets (faster in rain). It is stepped from `CarInteriorAnimator`'s wiper phase — the same number that swings the blade meshes, delivered through `WindowWeatherOverlay.setWipersActive`; the portal never free-runs it. Dwell (intermittent mode) and "wipers off" re-wet correctly because regrowth is real time, not phase. The decal fallback is stateless and can only show the sector under the blade *now*.
- **Clipping.** The portal mesh sits under `WorldPlaneClippingGroup` (four planes from the glass's bounding box, inset a seal's width — `windshieldAperture.ts`). three's node builder emits them as hardware clip distances. The planes are authored in the parent's local space and re-projected from `matrixWorld` on every `updateMatrixWorld`, because the cabin body rotates every frame *after* the interior update.

**What the portal reads.** `renderer/roadFrameRegistry.ts` (a second single-slot handoff, the reverse of `cabinOverlayRegistry`) exposes exactly one texture: the **pass-1 HDR intermediate** (`rgba16float` / `rg11b10ufloat`), plus its format, size, a `held` flag, and the packed weather values the road is graded with. Never the hidden Google Maps canvas, never `videoTexture`, never a rear-view feed — forward glass only, so rear-view billing rules are untouched. While a hop is held, pass 1 draws the frozen `previousFrameTexture`, so the intermediate *is* the held frame; `held` is reported on the probe. `Renderer.roadFrame.test.ts` pins that the publish block reads only `textures.intermediateTexture`.

**Why only lens interiors sample the road.** The intermediate is *pre*-`weather-post`: ungraded, no night, no fog, no ACES. Replacing the whole glass with it would show a different picture from the hole beside it (a bright daytime scene through the windshield at night). Confining the sample to beads a few pixels wide bounds any mismatch, and `createRoadDisplay` mirrors the stages that dominate the look — vibrance/saturation/contrast/temperature-tint/exposure → night → vignette → rain darkening → ACES — from the same packed values the road used (`RoadLook`, read in `Renderer.updateWeatherParams` / `updateColorParams` / `setShaderEffects`). `e2e/windshield-portal.spec.ts` shades uniform HDR texels through the real `weather-post` and through the mirror and requires them to agree (measured worst case ≈1 code value); `windshieldPortal.parity.test.ts` reads the shipped WGSL and fails, by name, when a mirrored constant or the stage order changes.

**Known deltas inside lenses** (small; beads are a few pixels wide): fog, humidity haze, dust, light shafts, lens flare, chromatic aberration, heat shimmer, headlights, dome light, sun/moon lighting, the night star field, and named-look 3D LUTs are not mirrored. Scene depth (#320) reaches the road only through fog, precipitation and DOF, so it adds no new delta; `windshieldPortal.parity.test.ts` fails if depth ever reaches a mirrored stage. Under `?hdr=1` the cabin target is 8-bit SDR, so the mirror uses the SDR ACES curve while the road uses the extended one. Under `?p3=1` the cabin converts sRGB→P3 primaries and the road does not, a slight saturation difference. The road's own screen-space `applyLensDroplets` (rain > 0.05) still draws under the cabin. The cabin runs on its own `requestAnimationFrame`, so lens content is up to one frame behind the road — the same relationship the compositor already has.

**Who owns the road texture.** The road renderer does, and destroys and replaces it on resize. `car/interior/roadFrameBinding.ts` reads it through `THREE.ExternalTexture`, which needs two guards (both verified on a real device, see the spec):

1. three's `dispose()` on an `ExternalTexture` calls `destroy()` on its source. The wrapper therefore gets `neuterDestroy(texture)`, whose `destroy()` is a no-op — a bare wrapper's `dispose()` produces `Destroyed texture … used in a submit` on the road's next frame.
2. three caches the bind-group view by size. A changed texture identity always gets a **new** wrapper, so a same-size replacement can't keep serving a view of the destroyed texture. The cabin re-reads the frame every cabin frame, before `render()`.

Because of (1), a wrapper three has finished with *can* be disposed — and is, on replacement and on `release()` — so three's per-texture bookkeeping (`renderer.info.memory.textures`, its dispose listeners) is released instead of drifting up on every road resize. That is safe only with `neuterDestroy` in place.

`RoadHdrFrame.device` names the `GPUDevice` that owns the texture. A cabin still on a previous device (the road renderer replaced without the device being lost, before the bridge hook has rebuilt car mode) refuses the frame rather than binding a foreign texture, which would be a validation error on every cabin submit.

**The decal draws the same drops.** The pattern lives once, in `src/shaders/glassDroplets.ts`: the portal and the decal's TSL twin build it through `dropletField` (`cabinPortalMaterial.ts`), and the decal's GLSL interpolates the same numbers. The decal cannot refract, so its drops only shade what is behind them (dark rim, darker top) and carry one small glint. Do not give them a colour: a painted drop stays daylight-bright at night. These two layers are the only rain in the cabin; anything drawn on the driver's side of the glass reads as rain falling onto the dash.

**When the portal stands down** (the glass keeps the hole + decal overlay; nothing is an error):

| Condition | Where |
| --- | --- |
| `?cabin=webgl`, or a failed `WebGPURenderer.init()` fallback | `resolveWindshieldPortalSupport` — the WebGL cabin cannot bind the road's `GPUTexture` |
| Shared device created without `clip-distances` (adapter lacks it, or `?no_clip_distances`) | `resolveWindshieldPortalSupport`; `collectOptionalDeviceFeatures({ enableClipDistances: false })` |
| `?portal=off` | `resolveWindshieldPortalSupport` — manual toggle on a capable device |
| Quality `low` | `setupWindowWeatherOverlay` builds no weather layer at all |
| No road frame yet, renderer torn down, or device lost mid-session | `WindshieldPortal.update()` reports not-live; `WindowWeatherOverlay` swaps the decal back in that frame |
| Road frame owned by a different `GPUDevice` than the cabin's | `WindshieldPortal.update()` refuses it (`portal.reason`: "different GPUDevice") until the cabin is rebuilt on the new device |

The gate is decided once, where the cabin renderer is constructed (`createCabinRenderer`), so it cannot disagree with the backend. Probe: `window.__CABIN_RENDERER_PROBE__.portal` → `{ active, reason?, clipDistances, frameFormat?, held? }`.

**Testing it.** Unit: `windshieldWetMask` / `windshieldAperture` / `roadFrameBinding` / `windshieldPortalSupport` / `windshieldPortal.parity` / `WindowWeatherOverlay` / `Renderer.roadFrame` tests. GPU: `npx playwright test --project=gpu e2e/windshield-portal.spec.ts` drives `e2e/fixtures/windshield-portal/*` on Chromium's software WebGPU adapter (SwiftShader, which exposes `clip-distances`); in that project a missing adapter is a failure, not a skip. Manual: car mode, rain on, WebGPU host — wiper arcs should leave a clean strip that re-wets; `?portal=off` or `?no_clip_distances` should fall back to the hole + decal with no console errors.

## Split frame tail and WebXR (#331)

With `?latelatch`, `?stereo=sbs|anaglyph`, or a WebXR session presenting, the road frame is **split**: the main submit renders pass 1 → weather (→ upscale) into the reproject pass's *present source* (`renderer/reproject/ReprojectPass.ts`), and a **tail** submit (`frameLoop.encodeAndSubmitTail`) runs `reproject.wgsl` and then the cabin composite into the swap chain — or into the headset's layer. In car mode the tail waits for the car loop of the same display frame (`reproject/frameTail.ts`), so road and cabin both use the POV of *this* frame. Without any of those, nothing is built and the frame is the pre-#331 frame (`Renderer.reproject.test.ts`).

- **Late latch** (`?latelatch`): the tail re-reads the POV and turns the packed frame by the difference — an exact rotation homography (`reprojectMath.latchRotation`), no depth. At rest it is `textureLoad` texel for texel (bit-exact, `e2e/gpu-foundation.spec.ts`). Probe: `__STREETVIEW_PROBE__.getLateLatch()` → `latchDeltaDeg` (> 0 while looking, 0 at rest), `mode`, deferred/dropped tails.
- **Stereo** (`?stereo=sbs|anaglyph`): each eye is gathered from the centre image by depth (scene-depth map blended with the ground-plane proxy; the proxy alone without the model) with a nearest-far-neighbour disocclusion fill and a 3-tap blur (off under reduced motion). No hole > 2 px at 64 mm on the depth golden (`e2e/stereo.spec.ts`). No extra Street View imagery for the second eye. With `sbs` the cabin draws two eye cameras into one side-by-side target (`car/interior/cabinStereo.ts`); the compositor maps halves to halves.

### WebXR fallback matrix

| Condition | What the user gets | Where |
| --- | --- | --- |
| No `navigator.xr` (Firefox desktop, most browsers) | No VR button at all | `xrSupport` → `no-webxr`; `XrCockpitButton` renders nothing |
| `?xr=off` | No VR button; boot asks for a plain adapter | `xrSupport` → `off` |
| WebXR without `XRGPUBinding` (Chrome without `chrome://flags/#webxr-webgpu-binding`) | Disabled button: "Needs WebGPU-XR …" with the flag named | `no-webgpu-binding` |
| Binding present, no headset runtime answers (or `isSessionSupported` hangs > 750 ms) | Disabled button: "No VR headset is available" | `no-immersive-vr` |
| WebGL2 fallback renderer (`?webgl2=1`) | Disabled button: "Needs the WebGPU renderer" | no shared device |
| Session granted without the `webgpu` feature | Session ended at once; the reason under the button | `startXrCockpit` → `XrUnavailableError` |
| `xrCompatible` adapter refused | Boot retries without it; XR then reads unavailable on that device | `bootDevice.ts` |
| Device lost in-session | Session ends, the frame loops go back to the window, the usual device-loss recovery brings 2D back; the button says why | `device.lost` → `session.end()` |
| User leaves the car view | Session ends | `CarModeView` unmount |
| A frame with no road frame packed (no live source, a skipped loop) | The last road frame re-aimed at the new head pose | `representXrFrame` |
| Layer format ≠ swap-chain format (e.g. `?hdr`'s `rgba16float`) | First frame builds the per-format pipelines and draws nothing; `?hdr`'s extended range is clipped to the 8-bit layer | `ReprojectPass.ensureFormat`, `CabinCompositePass.ensureFormat` |

**There is no WebGL XR path** and no three `WebXRManager`: one device, one compositor. While presenting the canvas swap chain is not touched (no mirror view).

## Backend Selection

Use URL flags:

```text
?renderer=webgpu
?renderer=webgl
?webgpu
?webgl
?legacyTransitions=1
?no_gpu_compute
```

With no flag (or `auto` / `webgpu`), the app probes **WebGPU only**. On failure it hard-fails with `window.webgpuProbe` + a blocking UI.

`?renderer=webgl` / `?webgl` / `setBackend('webgl')` do **not** start a WebGL weather session. Preference is recorded (`webgpuProbe.webglPreferenceDeferred`) and the boot still probes WebGPU only. GLSL reference: `src/renderer/webgl/weatherReference.glsl.ts`.

The selected backend is exposed for browser automation and debugging:

```js
window.rendererType              // "webgpu" when ready; unset on hard-fail
window.usingWebGPU               // boolean
window.usingWebGL                // always false (no live GL weather backend)
window.rendererFallbackReason    // string, empty when WebGPU is active; probe reason on hard-fail
window.webgpuProbe               // { ok, stage, reason, browserBrand, adapter, preference, webglPreferenceDeferred, capabilityMatrix }
```

`window.webgpuProbe.browserBrand` distinguishes Chrome vs Edge (and others) so device-matrix failures are not hidden behind a silent GL rescue. `#216` gpu-chores must check `webgpuProbe.ok` (or share the single Renderer `GPUDevice`) and must **not** call `requestDevice` after a failed probe.

Persist a preference or change debug settings from DevTools:

```js
window.streetViewRendererDebug.setBackend('webgpu');
window.streetViewRendererDebug.setBackend('auto');
window.streetViewRendererDebug.setBackend('webgl'); // ignored as a weather backend — reloads, still probes WebGPU
window.streetViewRendererDebug.getBackend();
```

The backend preference is stored in `localStorage` as `streetview.renderer`.

Legacy zoom/fade transition shaders (`transition-fade|zoom|zoom-blur|zoom-chromatic.wgsl`) are **opt-in** and only loaded when `?legacyTransitions=1` (or `?legacyTransitions=true`) is set. By default, production navigation uses the hold-pause path only.

## WebGPU Init Contract

`Renderer.ts` now uses an explicit adapter/configuration policy before creating pipelines:

- **Adapter request policy** — `?gpu=` takes a comma-separated token list (e.g. `?gpu=high,compat`):
  - `?gpu=low` / `?gpu=low-power` => `requestAdapter({ powerPreference: 'low-power' })`
  - `?gpu=high` / `?gpu=high-performance` => `requestAdapter({ powerPreference: 'high-performance' })`
  - `?gpu=fallback` (alias `software`) => `forceFallbackAdapter: true` — SwiftShader / software adapter for CI and boot-probe runs.
  - `?gpu=compat` (alias `compatibility`) => `featureLevel: 'compatibility'`; the default is `featureLevel: 'core'`.
  - `?gpu=features` => dump attempted/enabled optional features as JSON on the expanded WebGPU chip. Does **not** change `requestAdapter` options. Combine with other tokens (`?gpu=high,features`).
  - `featureLevel` is only sent when the browser exposes the field (duck-typed via `GPUAdapter.prototype`), so older Chrome still boots with the historical request shape. When it is not sent, the capability matrix reports `featureLevel: 'unknown'`.
  - Otherwise, battery heuristic (`navigator.getBattery`) prefers low-power when unplugged and <=20%; default is high-performance.
  - Adapter identity comes from the synchronous `adapter.info` (SSOT); the deprecated `requestAdapterInfo()` is not used.
- **Limit probing**: renderer checks required adapter limits (always `maxTextureDimension2D >= 4096`; compute weather additionally requires storage-buffer minima) and **hard-fails** the boot probe with a descriptive reason (no WebGL weather rescue).
- **Compute smoke**: after device + canvas configure, a tiny `@compute` pipeline is created so Edge/Chrome shader-backend gaps fail the probe instead of mounting a broken weather session.
- **Labels**: the device, its default queue, and the swap-chain configuration carry `streetview-device` / `streetview-queue` / `streetview-swapchain` (`DEVICE_LABELS`) so PIX, RenderDoc and `about:gpu` traces are readable.
- **Canvas configure** is a policy (`resolveCanvasOutputPolicy` + `buildCanvasConfiguration` in `deviceInit.ts`), not four literals. The default boot is unchanged and pixel-identical to the historical SDR swap-chain:
  - `format: navigator.gpu.getPreferredCanvasFormat()`
  - `alphaMode: 'opaque'`
  - `colorSpace: 'srgb'`
  - `usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC` — **`COPY_SRC` must never be dropped**; cinema clip capture and snapshots depend on it.
  - `?hdr=1` => `format: 'rgba16float'` + `toneMapping: { mode: 'extended' }` (Chrome 123+). No optional feature is needed — an `rgba16float` canvas is core WebGPU (it used to be gated on `float32-filterable`, which no HDR path reads and which most mobile adapters lack). Whether the browser honours it is decided by the configure itself: a rejected descriptor falls back to SDR (below). Extended tone mapping is what stops the HDR intermediate being crushed to 8-bit at the display. Output-referred only — the weather uniform layout stays 44 floats.

    When the **applied** tone mapping is `extended` (never the requested flag — a rejected configure falls back to SDR and `bootDevice` rewrites the policy from `appliedCanvas`), both weather passes fetch their `hdr_grade` linked variant (`weather-post.hdr_grade.wgsl`, `weather-post-compute.hdr_grade.wgsl` — `weatherPostShaderFile` / `computeWeatherShaderFile` in `shaderFeatureVariants.ts`), whose `aces_tonemap` is the output-referred one (`src/shaders/weather/grade.wesl`). The ACES shoulder is evaluated against `EXTENDED_TONEMAP_HEADROOM` (4.0, SDR-relative) rather than assuming SDR white is the peak, so sun flare and headlights land in display headroom instead of clamping flat at 1.0. At headroom 1.0 the body is algebraically the SDR one. **No new uniform slot, no layout change** — the swap is a pipeline-create-time source substitution, the same mechanism as the subgroup and dual-source variants, and `npm run validate:shaders` naga-checks both assembled variants. Default SDR boot compiles the byte-identical historical shader; `shaderFeatureUses.extendedToneMapping` on the capability matrix says which ran.
  - `?p3=1` => `colorSpace: 'display-p3'`. `?p3=auto` follows `matchMedia('(color-gamut: p3)')`; `?hdr=auto` follows `matchMedia('(dynamic-range: high)')`. Both flags default to `off`, so nothing changes without an explicit opt-in.
  - `viewFormats` stays `[]` on HDR configure — there is no GPU UI overlay sampling an sRGB view of the swap-chain.
  - If the browser rejects the requested descriptor, the renderer re-configures as SDR sRGB, records `canvasDowngradeReason` on the capability matrix, and uses the applied format as its presentation format.
- **Uncaptured errors**: `device.addEventListener('uncapturederror')` counts errors onto `capabilityMatrix.uncapturedErrorCount` / `lastUncapturedError`, logs them, and surfaces them on the backend chip. This is separate from the `device.lost` promise so the two paths never double-dispose.
- **Device loss path**: on `device.lost`, renderer stops rendering, tears down GPU resources, calls `context.unconfigure()`, and reports the loss to `WebGPUCanvas.tsx`, which re-inits through `DeviceLossRecovery` (`renderer/deviceLossRecovery.ts`): at most 3 attempts per incident with exponential backoff (0.5 s, 1 s, 2 s), then a terminal "GPU unavailable" overlay. A loss the renderer **caused** is never reported: `Renderer.destroy()` (and `bootDevice` on its own post-device failure paths) marks the teardown as intended first, so a failed boot can no longer loop destroy → lost → re-init → fail. A `destroy()` from anywhere else is treated as a genuine loss. The canvas context is acquired before `requestDevice`, and every failure after the device exists destroys it.
- **Validation-safe pipelines**: every shader module and pipeline is built through `renderer/gpuPipelineFactory.ts` — `getCompilationInfo()` errors (logged as `file:line:col`), `create*PipelineAsync` rejections, and validation error scopes all become promise rejections instead of invalid objects that poison the frame's command buffer. `gpuObjectLabels.test.ts` forbids direct `createShaderModule` / `create*Pipeline` calls and unlabeled ones. Error scopes are one stack per device and pass inits run concurrently, so a scope is never held open across an `await`.
- **Pass isolation** (`renderer/framePasses/`): the frame is an ordered registry — `streetview` (100, required) → `historical-wipe` (200) → `weather` (300) | `present-fallback` (310) → `cabin-composite` (400). All passes initialise concurrently; each ends `ready` or `failed(reason, compilation)` on `window.webgpuProbe.passes`, and only ready + enabled passes are encoded. A failed optional pass is skipped (the cabin falls back to the CSS overlay + 2D latch, the wipe to the crossfade); a failed `weather` pass is replaced by `PresentFallbackPostProcessor` (pass 1 → ACES → swap chain, inline WGSL) so the road frame still presents; a failed `streetview` pass fails boot at probe stage `pipeline`. A new pass is a file plus a `registry.register(...)`, with its **own** uniform buffer — the weather layout does not grow.
- **Canvas backing store**: `components/canvasBackingStore.ts` sizes the canvas to CSS × DPR from a `ResizeObserver` (`devicePixelContentBoxSize` where it agrees with CSS × DPR, else `contentBoxSize × devicePixelRatio`; a `(resolution)` media query catches DPR-only changes), capped by the quality tier's `pixelRatio` (never below 1) and clamped to `device.limits.maxTextureDimension2D`. The device requests `min(adapter.maxTextureDimension2D, 8192)` rather than the 4096 floor, and `TextureLifecycle` clamps the intermediate and downscales an oversize Maps canvas into the largest texture that fits.
- **Live upload readback**: the canvas stability fingerprint (`drawImage` + `getImageData` of the Maps canvas) runs only while a source is unproven, after a source or size change, and at 1 Hz — never per frame.
- **Adapter probe surface**: a summarized adapter record is logged once and exposed at `window.rendererAdapterInfo` for diagnostics.
- **One device per thread**: on the main thread `adapter.requestDevice()` is called in exactly one place (`renderer/bootDevice.ts`, reached only from `Renderer.init()`); chores, weather and the cabin share that device. The only other call site is the opt-in scene-depth Worker (`renderer/depth/depthWorker.ts`), whose device runs the depth model and renders nothing — a `GPUDevice` cannot be posted into a Worker, and a model fault must not take the road down (`docs/SCENE_DEPTH.md`). Enforced by `deviceInit.test.ts`. After a failed boot probe, `#216` chores must use `isWebGpuProbeOk()` / WASM-JS and must **not** call `requestDevice` again.

## In-App Control

All of the above is also reachable without DevTools: a small `WebGPU` / `WebGPU failed (Chrome|Edge|…)` chip is pinned to the bottom-left corner whenever backend info is available (including hard-fail). Clicking it expands a panel with a WebGPU button and a **disabled** “WebGL2 (reference)” control. On success the panel shows the capability-matrix diagnostics (including optional-feature counts; `?gpu=features` dumps attempted/enabled JSON). On hard-fail it shows `webgpuProbe` brand / stage / adapter / reason. The chip is a thin UI wrapper — `window.webgpuProbe` and `window.streetViewRendererDebug` remain the scripting surfaces.

## Effect Isolation

Effect isolation and wireframe remain URL/debug flags on the **live WebGPU** path (`RendererDebugOptions`). The retired GLSL reference still contains the same isolation branches for must-match tests.

```text
?effect=raw
?effect=color
?effect=weather
?effect=fog
?effect=night
?effect=lighting
?wireframe
```

At runtime:

```js
window.streetViewRendererDebug.setEffectIsolation('weather');
window.streetViewRendererDebug.setWireframe(true);
window.streetViewRendererDebug.getDebugOptions();
```

The isolation value is stored in `localStorage` as `streetview.effect`. `wireframe` is a screen-space UV/grid overlay because the Street View renderer is a fullscreen pass, not a mesh renderer.

### `?effect=weather` visual checklist (epic #171)

Use this when changing rain/snow particle math in `weather-post.wgsl`, `weather-post-compute.wgsl`, or the GLSL reference `src/renderer/webgl/weatherReference.glsl.ts`:

1. Raise snow (and rain) intensity above 0 in the Weather panel.
2. **WebGPU default** — flakes/streaks must fall **downward** (top-origin UV; `st.y - t * …`).
3. **GLSL reference** — same downward direction. The vertex shader flips `vUv.y` to top-origin; particle Y time terms must stay **negative** (`WEATHER_FALL_Y_SIGN = -1` in `src/config/carSpatialModel.ts`). Locked by `webglLookParity.test.ts`.
4. Optional: **`?weather=compute`** on WebGPU — match fragment fall direction.
5. **WebGPU night preset** — road readable with headlights; not crushed black. Floors live in `carSpatialModel.ts` (`NIGHT_BASE_FLOOR` / `NIGHT_SKY_FLOOR`).

## Weather Post-Process: Fragment vs Compute

The WebGPU backend's second pass (weather rain/snow/fog/color grading) has two implementations that render the same effects from the same 44-float parameter layout:

- **Fragment** (default): `src/renderer/WeatherPostProcessor.ts` + `public/shaders/weather-post.wgsl`. A single fullscreen-triangle render pass sampling the HDR intermediate texture.
- **Compute**: `src/renderer/ComputeWeatherPostProcessor.ts` + `public/shaders/weather-post-compute.wgsl`. A compute pass (`@workgroup_size(16, 16, 1)`) writes into an `rgba16float` storage texture (half the bandwidth of the old `rgba32float`; the colour history matches it, particle state stays `rgba32float`), followed by a cheap `textureLoad` blit render pass to the canvas. Its bind group is built once per ping-pong parity, not per frame. It exposes `image_video_effects`-compatible bindings for depth textures, data textures, and a `plasmaBuffer` storage array. Live resources: `writeDepthTexture` / `readDepthTexture` (bindings 6/4, view-depth ping-pong), `plasmaBuffer` (binding 12, WASM fBm tile), and — when GPU particles are on — `dataTextureA/B` (bindings 7/8, density splat + particle state). `dataTextureC` stays a 1x1 dummy. Integrate/splat live in `public/shaders/weather-particles.wgsl`.

Both read the same `44-float` weather parameter layout, defined once in `src/renderer/weatherUniformLayout.ts` (`WeatherParamIndex`) and mirrored in both WGSL files' comments — see "Shader Uniform Layouts" in `AGENTS.md`.

The one intentional difference is the *contents* of the CPU noise tile: the fragment path is fed a single Perlin octave (`fill_noise_buffer`) so its default look is unchanged, while the compute path gets a 4-octave fBm tile (`fill_fbm_buffer`). `WebGPUCanvas` selects this from `renderer.getWeatherPostProcessMode()`. The bilinear sampler itself is identical in both shaders and guarded by `weatherShaderParity.test.ts`; see `docs/WASM_BRIDGE.md`.

Select the pipeline with:

```text
?weather=compute
?weather=fragment
```

or persist a choice from DevTools:

```js
window.streetViewRendererDebug.setWeatherMode('compute');
window.streetViewRendererDebug.setWeatherMode('fragment');
window.streetViewRendererDebug.getWeatherMode();
```

Like `setBackend`, `setWeatherMode` persists to `localStorage` (`streetview.weatherMode`) and reloads the page. With no explicit URL flag or stored preference, the mode falls back to the detected visual quality preset's `weatherPostProcessMode` (`src/config/visualPresets.ts`): **Low and Medium default to `'fragment'`; High and Ultra default to `'compute'`.** High budgets 2000 particles, which only the compute path can allocate.

### High → fragment: the one-step degrade

Compute weather raises the required adapter limits (`checkRequiredLimits`), so a High-preset boot can fail the limit gate on an adapter that would have run fragment weather fine (Intel iGPUs are the case in point). `createStreetViewRenderer` re-boots **once** on fragment weather when, and only when, all of:

- the first boot failed at `webgpuProbe.stage === 'limits'`, and
- the compute mode came from the quality **preset** — `getWeatherPostProcessModePolicy().source === 'preset'`.

An explicit `?weather=compute` or a stored `streetview.weatherMode = 'compute'` is never second-guessed: it still hard-fails, because an explicit request that silently runs something else is a lie about the pipeline. The degrade is likewise never silent — it is published on `window.webgpuProbe.weatherDegrade` as `{ from, to, reason }`, and a failing fragment retry hard-fails rather than degrading a second time.

GPU particles follow the mode, not the degrade: after a degrade the boot is on fragment weather, so `isParticlePrecipitationEnabled` is false. Low and Medium never allocate the particle textures even under a forced `?weather=compute`.

**This is WebGPU-only.** There is no live WebGL2 weather session. `?weather=compute` selects the compute WGSL path; the GLSL reference is fragment-only SDR.

Rain, snow, fog, color grading, night/headlight lighting, astronomical effects, WASM dust turbulence, and the cinematic camera FX are at parity between the two WGSL paths; every shared helper has a single WESL source (`src/shaders/weather/`, `src/shaders/lib/`) that both paths link (`linkedShaders.test.ts` fails on a second copy). The compute path **adds** a WASM-seeded GPU particle layer (bindings 7/8) on top of the shared procedural rain/snow; the fragment path does not.

Compute binding still backed by a 1x1 dummy: `dataTextureC`. Binding 4/6 are a full-res **depth ping-pong** pair. Bindings 7/8 are a half-res density splat + compact particle-state grid when GPU particles are enabled (High/Ultra compute weather). See `docs/GRAPHICS.md` §5.

## Runtime contexts — the capability manifest (#361)

`src/runtime/contexts.ts` answers "what is this machine and what may we use",
once, for every subsystem. It is a frozen snapshot (replaced, never mutated),
published on **`window.__SV__.contexts`**:

| Section | Filled by | Contents |
| --- | --- | --- |
| `gpu` | `bootDevice.ts` (`recordGpuContext`) once the road's adapter exists | the `requestAdapter` options actually sent, `adapter.info` (vendor / architecture / device / description), adapter features, the features enabled on the road's device, limits, feature level, `xrCompatible` |
| `display` | first read (sync) + `matchMedia` change events | `hdr` = `(dynamic-range: high)`, `p3` = `(color-gamut: p3)`, `refreshHz` measured over 30 frames at boot (median interval, through `xr/frameClock.ts`) |
| `audio` | `audio/audioRuntime.ts` when it creates the one context | `sampleRate`, `baseLatency`, `outputLatency` |
| `isolation` | first read | `crossOriginIsolated` (the cabin param ring needs it) |
| `storage` | boot (`navigator.storage.estimate()`) | `quota`, `usage` |
| `power` | boot (`navigator.getBattery()`, then its change events) + first read | `battery` `{ charging, level }` (null without the API), `saveData` |

Rules:

- **No other module** calls `matchMedia` for HDR / P3 or reads
  `navigator.getBattery` — `runtime/contexts.scan.test.ts` enforces it. The
  battery heuristic (`deviceInit.ts`), the canvas `auto` gates
  (`readDisplayOutputCapabilities`), the cabin overlay's `?p3=auto`
  (`createCabinRenderer.ts`) and the battery saver (`useDeviceDetection.ts`)
  all read it.
- **HDR / P3 by detection.** `?hdr` / `?p3` default to `auto`: a display that
  matches gets extended tone mapping + `rgba16float` / display-p3 without a
  flag; `?hdr=0` / `?p3=0` force them off (byte-identical SDR sRGB), `=1` force
  them on. The applied result still comes from `context.getConfiguration()`.
- **Display changes** (a window dragged to another monitor) notify
  `subscribeDisplayChanges`. `WebGPUCanvas` calls
  `Renderer.applyDisplayOutputChange()`: a colour-space-only change is
  re-configured in place through `configureCanvasContext`; an HDR change moves
  the swap-chain format every pipeline is built for, so the renderer is rebuilt
  (an intended teardown, never counted as a device loss).

### The depth Worker follows the road's policy

The scene-depth Worker (`renderer/depth/depthWorker.ts`) owns the one
`requestDevice` outside `bootDevice.ts`. Its `init` message now carries the
road's resolved adapter options (`depthAdapterPolicy.ts`:
`buildDepthAdapterRequest(contexts.gpu)` — power preference from the battery
heuristic or `?gpu=low|high`, feature level, `forceFallbackAdapter`; never
`xrCompatible`) and the road adapter's identity:

1. Request with the road's options.
2. If `adapter.info` vendor / architecture / device differ from the road's,
   retry **once** with the opposite power preference; keep the retry only if it
   matches.
3. Otherwise accept the policy's adapter and report `adapterMismatch: true`
   (and `powerPreference`) on `__SCENE_DEPTH__`.

ORT's kernels assume a core device, so the Worker asks for
`core-features-and-limits` when the adapter offers it (the road keeps
compatibility mode under `?gpu=compat`).

**Device loss** in the Worker is recovered by `DepthController` with the
road's capped backoff (`deviceLossRecovery.ts`: 3 tries per incident, 500 ms
doubling): the estimator and Worker are re-created, depth reads
`state: 'recovering'` meanwhile (map weight 0), and the semantic session is
re-loaded by `Renderer.setSceneSemantic` once depth is ready again — no user
toggle. `__SCENE_DEPTH__` reports `recoveries`, `recoveryAttempt` and
`lastLossReason`. With `?debug`, `__SV__.renderer.loseDepthDevice()` destroys
the Worker's device to exercise it (`e2e/scene-depth.spec.ts` checks recovery
within 10 s).

### One AudioContext

`audio/audioRuntime.ts` owns the only `createBrowserAudioContext()` call; an
ESLint `no-restricted-syntax` rule fails any other `new AudioContext`. Sources
connect to named buses — `cabin` (the WASM cabin engine), `radio`, `wind`
(`WindAudio`), `ui` (science-lab equipment), `voice` (empty, for #343 / #354) —
each a `GainNode` into a master gain → `DynamicsCompressorNode` limiter →
`destination`. `WindAudio` stays off while the cabin engine runs, now by a
`wind` bus mute held by `carAudioGraph.attachCabinEngine`. The context is
reference-counted and suspended (never closed) when unused or when the page is
hidden; it resumes on visibility or the next gesture.
`__CABIN_AUDIO_PROBE__.contexts` reports the live count (1 in a car session).

## Capability matrix (WebGPU device init)

Enforced in `src/renderer/deviceInit.ts` and exposed on `window.rendererAdapterInfo` after init.

| Surface | Policy | Notes |
| --- | --- | --- |
| `float32-filterable` | Requested when adapter exposes it | Compute weather storage reads. No longer gates `?hdr` |
| `maxTextureDimension2D` | `min(adapter, 8192)`; boot fails below 4096 | The canvas backing store (CSS × DPR) and the Maps canvas upload are clamped to it |
| `timestamp-query` | Requested when adapter exposes it | **Used:** GPU pass timings in the performance overlay (P), via `timestampWrites` on the render/compute pass descriptor |
| `timestamp-query-inside-passes` | **Not requested** | No shipping browser exposes this name (Chromium's is `chromium-experimental-timestamp-query-inside-passes`), so requesting it never enabled anything. `GpuPassTimer` keeps its `'inside-passes'` branch for a device that does expose it. |
| `timestampWriteStrategy` | `'pass-descriptor'` / `'inside-passes'` / `'none'` | Which stamping path `GpuPassTimer` actually took this boot |
| `subgroups` | Requested when adapter exposes it | **Used:** gpu-chores hist coalesced atomics (the `subgroups` variant, `gpu-chores-hist.subgroups.wgsl`). The scalar default stays naga-clean. (The compute-weather luma firefly reduce that used to be listed here was never applied — its assembler's guard matched the shader's own comment — and its body fails Tint's subgroup-uniformity check; #372 removed it rather than change the look.) `?gpu=compat` does not require the feature. |
| `shader-f16` | **Not requested** | **Unused in production WGSL**, so it is no longer requested (an enabled-but-unused feature only narrows the adapters a re-init can land on). `scripts/f16-naga-spike.wgsl` is the probe; naga-cli is installed unpinned in CI and newer builds now accept `enable f16`, so the guard in `validateShaders.test.ts` asserts the shipped state (no `enable f16;` in production WGSL, `shaderFeatureUses.shaderF16` false) rather than a validator version. Flipping it needs a production shader that actually uses `f16`. |
| `rg11b10ufloat-renderable` | Requested when adapter exposes it | **Used:** Pass-1 HDR intermediate is `rg11b10ufloat` when enabled and alpha is unused; otherwise `rgba16float`. Recorded as `capabilityMatrix.intermediateFormat`. |
| `dual-source-blending` | Requested when adapter exposes it | **Used:** fragment weather `fs_main` also outputs precip as `@blend_src(1)` (the `dual_source` variant, `weather-post.dual_source*.wgsl`); over the cleared target it equals the in-shader `col + precipAdd` default. Before #372 the variant used the pre-spec `@second_blend_source`, which Tint rejects — the weather pass failed to compile wherever the feature was enabled. |
| `clip-distances` | Requested when adapter exposes it; `?no_clip_distances` leaves it out | **Used:** gates the cabin's windshield portal — three emits the portal's aperture planes as hardware clip distances (no fragment `discard`). Without it the glass keeps today's hole + decal overlay. See § Windshield portal |
| `xrCompatible` | Adapter requested with `xrCompatible: true` only when boot detection found a WebGPU-XR headset (`xr/xrSupport.ts`: `navigator.xr` + `XRGPUBinding` + `isSessionSupported('immersive-vr')`); an adapter refused that way is re-requested without it | The one device must be XR-compatible from creation — there is no `makeXRCompatible` for WebGPU. `false` = no Enter VR. `?xr=off` never asks. See § Split frame tail and WebXR |
| `core-features-and-limits` | Requested when adapter exposes it **and** not `?gpu=compat` | Must not undo compatibility mode |
| `optionalFeaturesAttempted` / `Enabled` | Attempted = `OPTIONAL_FEATURES_ATTEMPTED`; enabled = `requestDevice` list | Chip count; `?gpu=features` dumps JSON including `intermediateFormat` and `shaderFeatureUses` |
| `intermediateFormat` | `rgba16float` (default) or `rg11b10ufloat` | Packed format only when `rg11b10ufloat-renderable` is enabled |
| `maxTextureDimension2D` | Required ≥ 4096 | Panorama + HDR intermediate |
| `maxStorageBufferBindingSize` / `maxBufferSize` | Required ≥ 65536 when `?weather=compute` | WASM noise tile + particle buffer headroom |
| `maxComputeWorkgroupSizeX/Y` | Required ≥ 16 when compute weather; ≥ 8 (and 64 invocations) added on fragment boots only when the adapter has them | Weather `@workgroup_size(16,16,1)`; chores `@workgroup_size(8,8,1)` never fail boot |
| Sampler `maxAnisotropy` | Low=1, Medium=2, High=4, Ultra=8 | Clamped to `device.limits.maxAnisotropy`; fragment path only |
| `featureLevel` | `'core'` (default) / `'compatibility'` (`?gpu=compat`) / `'unknown'` | `'unknown'` when the browser has no `featureLevel` field |
| `forceFallbackAdapter` | `true` only for `?gpu=fallback` | Software adapter for CI and probe runs |
| `canvasFormat` | Preferred canvas format, or `rgba16float` with HDR on (an HDR display by default, or `?hdr=1`) | Pipelines follow whatever configure actually applied |
| `canvasColorSpace` | `'display-p3'` on a P3 display (default `?p3=auto`) or `?p3=1`; `'srgb'` otherwise / `?p3=0` | |
| `canvasToneMapping` | `'extended'` on an HDR display (default `?hdr=auto`) or `?hdr=1`; `'standard'` otherwise / `?hdr=0` | Drives the output-referred `aces_tonemap` swap; mirrored as `shaderFeatureUses.extendedToneMapping`. An SDR display (or `?hdr=0&p3=0`) is the historical descriptor byte for byte |
| `viewFormats` | `[]` today | Reserved for future sRGB-variant views |
| `canvasDowngradeReason` | Set when an HDR/P3 configure was rejected | Renderer re-configures SDR sRGB and keeps going |
| `uncapturedErrorCount` / `lastUncapturedError` | Counted from `uncapturederror` | Shown on the backend chip |
| `gpuChoresWorkgroupSize` | Always `8` | `#216` hist/downsample `@workgroup_size(8,8,1)` — independent of weather 16×16 |
| `gpuChoresKillSwitch` | `true` when `?no_gpu_compute` | Chores fall back to WASM/JS; **weather fragment/compute is unchanged** |
| `gpuChoresGpuEligible` / `gpuChoresIneligibleReason` | `false` + the limit when `maxComputeWorkgroupSizeX/Y < 8` or `maxComputeInvocationsPerWorkgroup < 64` | `GpuChores` skips GPU init (WASM/JS) without setting the kill switch; pipeline-create `catch` stays as a second guard |

GPU timings (when `timestamp-query` is enabled) are published on `window.rendererGpuTimings` and shown in **Performance Stats** (press P): Pass1 (panorama → HDR), weather (fragment or compute), and blit (compute only).

### How spans are stamped

`src/renderer/gpuPassTimer.ts` declares each span on the pass descriptor — `timestampWrites: { querySet, beginningOfPassWriteIndex, endOfPassWriteIndex }` on `beginRenderPass` / `beginComputePass` — rather than calling the deprecated `GPUCommandEncoder.writeTimestamp` / pass-encoder `writeTimestamp`. Slot map: 0/1 pass 1, 2/3 weather, 4/5 the compute blit.

`GpuPassTimer` probes the device once at construction (a dropped, never-submitted encoder) and records the result as `capabilityMatrix.timestampWriteStrategy`:

| Strategy | When | Browsers |
| --- | --- | --- |
| `'pass-descriptor'` | `timestamp-query` enabled and the descriptor probe is accepted | Chrome / Edge 121+, Firefox Nightly, Safari TP — i.e. everything that ships `timestamp-query` today |
| `'inside-passes'` | The descriptor probe throws **and** `timestamp-query-inside-passes` is enabled | Legacy-only implementations that still expose pass-encoder `writeTimestamp` |
| `'none'` | No `timestamp-query`, or neither path is usable | SwiftShader, CI smoke, `?gpu=fallback` |

On `'none'` every entry point is a no-op, the query set is never resolved, and the overlay reads `available: false`. `markPassStart` / `markPassEnd` are no-ops except on `'inside-passes'`; nothing calls encoder-level `writeTimestamp` any more. `timestamp-query-inside-passes` is no longer requested (see the capability matrix), so `'inside-passes'` is only reachable on a device that enables it some other way.

Timestamps are only written while the performance overlay (P) is open (`setGpuPassTimingsWanted` in `gpuPassTimingStore.ts`, driven by `useAppTelemetry`): with it closed the frame loop passes no timer, so there is no per-frame resolve, copy or `mapAsync`. Slots are assigned per pass id (`TIMESTAMP_SLOTS` in `frameLoop.ts`); `present-fallback` shares the weather span.

## gpu-chores (panorama analysis, #216)

Histogram / downsample / reduce for gauges, snapshot picker thumbs, and an auto-exposure **hint**. This is **not** another weather physics pass and must not share bind groups with `weather-post-compute.wgsl`.

- Jobs: `luma_histogram_bt709` (256-bin Rec.709, 1/4-res samples), `downsample_2d` (integer box filter), `reduce` (mean/min/max luma).
- Backend order: WebGPU compute on the **shared Renderer `GPUDevice`** → WASM → JS. No second `requestDevice`. Chrome **or** Edge probe failure (`webgpuProbe.ok === false`) degrades chores to WASM without tearing down weather.
- Kill switch: `?no_gpu_compute` (bare / `=1` / `true`). Does **not** force `?weather=compute` off. Rain still draws on the fragment path with chores disabled.
- Breadcrumbs: `window.__GPU_CHORES__` (`backend`, `killSwitch`, `jobs`, last mean/min/max/ms) and `window.streetViewRendererDebug.getGpuChores()`.
- Consumers: Performance Stats **Scene luma** gauge (incl. AE EV hint; does not mutate the exposure slider) and snapshot gallery thumbs via `downsample_2d`.
- Goldens: `cpp/tests/goldens.json` / `goldens_generated.h` (`luma_histogram_bt709`, `reduce_luma_bt709`, `downsample_2d`). GPU vs WASM is a gauge signal when an adapter exists; jsdom has no GPU.

Workgroups are `(8,8)`. Do not spin a second GL context on the panorama working set for histograms.

WGSL compile validation: `npm run validate:shaders` (requires `naga` CLI — CI installs via `cargo install naga-cli`).

## Parity Notes

Live weather is WebGPU fragment vs compute. The GLSL in `src/renderer/webgl/weatherReference.glsl.ts` is an SDR **reference** (not constructed at runtime) used by `webglLookParity.test.ts` for must-match literals.

Current parity:

- Shared source: Google Maps panorama canvas.
- Shared controls: color grading, rain, snow, wind, fog, night intensity, headlights, dome light, sun/moon camera-aware lighting.
- Shared camera state: heading, pitch, and zoom.
- Boot chain: WebGPU probe → ready **or** hard-fail (no GL weather session).
- Shared browser breadcrumbs (`webgpuProbe`, renderer globals) for Playwright and manual debugging.

Known differences (GLSL reference vs live WGSL):

- WebGPU keeps the HDR two-pass `rgba16float` path; the GLSL reference is a single-pass SDR approximation.
- WebGPU transition snapshots use GPU textures. CPU `transitionSource` is diagnostics-only now.
- Some atmospheric effects in `weather-post.wgsl` are simplified in GLSL.

### Backend parity checklist (debug matrix)

| Effect | Budget | WebGPU fragment | WebGPU compute | GLSL reference |
| --- | --- | --- | --- | --- |
| Rain direction | **must match** | Downward | Downward | Downward |
| Snow direction | **must match** | Downward | Downward | Downward |
| Night readability | **must match** | Road/UI readable with headlights | Same target as fragment | Approximate, same readability target |
| Overcast sun kill | **must match** | CPU `weatherCohesion` | Same CPU pack | Same CPU pack (shaft/flare uniforms) |
| Rain darken `mix(0.22, 0.10)` | **must match** | Yes | Yes | Yes (was 0.045/0.020) |
| Humidity haze mix | **must match** | Distance + color + 4-tap blur | Same mix, `textureSampleLevel` blur | Distance + color mix, no blur |
| Fog/headlights controls | best effort | Full | Full | Approximate |
| fBm / WASM dust | skip | Fragment Perlin tile | fBm tile | None |
| DOF / motion blur | skip | High / Ultra, reduced-motion gated | Same | Ignores slots 38/39 |
| GPU particles | skip | No | High/Ultra compute | No |

There is no WGSL drift to guard between the two paths: both link the same helpers from `src/shaders/weather/` (`linkedShaders.test.ts` fails on a second definition; `weatherShaderStructure.test.ts` pins what differs on purpose). `src/renderer/webglLookParity.test.ts` locks the must-match GLSL literals (rain darken, haze color, fall Y).

## GLSL reference notes

The retired WebGL2 weather class is gone from the runtime module graph. When must-match atmosphere literals change:

1. Keep parameter indices aligned with the 44-float weather layout in `src/renderer/weatherUniformLayout.ts`, `packWeatherParams.ts`, both weather processors, `src/shaders/weather/bindings.wesl`, and `WebGPUCanvas.tsx`.
2. Update `uWeather[...]` reads in `src/renderer/webgl/weatherReference.glsl.ts` so `webglLookParity.test.ts` still passes.
3. Route debug isolation through `RendererDebugOptions` on WebGPU.

## Changing weather uniforms

The live WebGPU paths (fragment + compute) must stay lockstep on the same 44-float layout. When adding, renaming, or reordering a weather parameter:

1. Update `WeatherParamIndex` and `WEATHER_PARAMS_FLOAT_COUNT` in `src/renderer/weatherUniformLayout.ts`.
2. Update `packWeatherParams` / `createDefaultWeatherParams` in `src/renderer/packWeatherParams.ts`.
3. Update `src/shaders/weather/bindings.wesl`: the fragment `struct WeatherParams` and the `p_*` accessor pair (compute `ep(i)` / fragment `p.field`), then `npm run gen:shaders`.
4. Confirm both `WeatherPostProcessor` and `ComputeWeatherPostProcessor` still satisfy the exported `WeatherPostProcessorLike` interface (`src/renderer/weatherPostProcessorTypes.ts`).
5. Update GLSL `uWeather[...]` reads in `src/renderer/webgl/weatherReference.glsl.ts` when must-match literals are involved.
6. Update the hard-assert name→index table in `src/renderer/weatherUniformLayout.test.ts` and packing fixtures in `packWeatherParams.test.ts`.
7. Run `CI=true npm test -- --watchAll=false` (these suites do not require a real GPU).
