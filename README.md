# WebGPU StreetView

A high-performance Google Maps Street View viewer with an immersive 3D car interior experience, built with React 19, WebGPU, and Three.js.

[![CI](https://github.com/ford442/webgpu_streetview/actions/workflows/ci.yml/badge.svg)](https://github.com/ford442/webgpu_streetview/actions/workflows/ci.yml)
[![React](https://img.shields.io/badge/React-19.1.1-61DAFB?logo=react)](https://react.dev/)
[![WebGPU](https://img.shields.io/badge/WebGPU-Latest-FF6B00)](https://gpuweb.github.io/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript)](https://www.typescriptlang.org/)
[![Three.js](https://img.shields.io/badge/Three.js-0.160-000000?logo=three.js)](https://threejs.org/)

**Live demo**: https://test.1ink.us/streetview

---

## Overview

WebGPU StreetView intercepts the hidden canvas rendered by the Google Maps JavaScript API and re-draws it using a custom WebGPU pipeline. This unlocks GPU-accelerated post-processing — HDR color grading, procedural rain and snow, vignette — that would not be possible through the Maps API alone. On top of the panorama it layers a fully animated Three.js car interior, turning the browser into a virtual road-trip cockpit.

```
Composite Browser Output
├── Three.js car interior (WebGL canvas overlay)
├── React dashboard UI (DashboardUI.tsx)
├── Pass 2: weather + color grading  (weather-post.wgsl → screen)
├── Pass 1: panorama render          (streetview.wgsl  → rgba16float HDR)
└── Hidden Google Maps StreetViewPanorama (DOM canvas)
```

---

## Features

### Rendering Pipeline
- **WebGPU dual-pass pipeline** — panorama captured into an `rgba16float` HDR intermediate texture, composited with weather and color-grading effects before display
- **WGSL shaders** loaded at runtime from `public/shaders/`; no shader compilation at build time
- **HDR color grading** — vibrance, saturation, contrast, exposure, color temperature, tint; adjustable live via the Color Grading panel
- **Procedural weather** — multi-layer rain streaks (4 tilted layers) and drifting snowflakes (5 size-varying layers) composited in the post-process pass; intensity and wind are live uniforms
- **Quality presets** — Low / Medium / High / Ultra, auto-detected from device memory + CPU cores; smoothly degrade bloom, depth-of-field, film grain, shadow maps, anisotropy

### Navigation
- **360° free-look** — mouse drag for heading & pitch, scroll to zoom, WASD for directional movement
- **Cruise mode** — automatically advances to the nearest panorama link on a timer (a Street View link graph walk)
- **Routed road trips** — open **🧭 Trip**, pick a destination (place search or `lat, lng`) and up to three via-points, and **Drive**: cruise follows the real road route, choosing at each junction the Street View link that tracks it. Routes come from an OSRM-compatible endpoint (`ROUTING_ENDPOINT` in `config.js`; the public OSRM demo by default — development / low volume only), never Google Directions. On-route hops make no extra Maps calls; leaving the route costs one metered re-snap. The car's centre screen shows the next turn, distance, ETA and a breadcrumb, and the trip computer counts road distance. Routes draw on the globe, export as GPX, share as `?route=lat,lng;lat,lng` links, and reach shared-session guests. A recorded tour can be driven by road (**Drive by road** in Tours)
- **Scene depth** (opt-in, weather panel, High/Ultra quality) — a depth model running on your GPU (downloaded once, ~25 MB) lets fog pool down the street, rain hide behind near walls, depth of field focus on what is near, and hops dolly with parallax; see [`docs/SCENE_DEPTH.md`](docs/SCENE_DEPTH.md)
- **Live conditions** (opt-in, weather panel) — the real current weather at the panorama from [Open-Meteo](https://open-meteo.com/) eases onto rain / snow / fog / wind over a second, with the sky on pano-local time; moving any weather slider takes over until **Resume live**
- **Local weather and elevation on the dash** — in car mode the centre screen shows the real temperature and conditions at the panorama, and its ground elevation (Open-Meteo, no Maps call); the weather effects stay as you set them
- **Bookmarks** — named positions persisted to `localStorage`
- **Location history** — breadcrumb trail of visited panoramas with one-click recall
- **Compass** — real-time cardinal direction overlay

### Car Mode
- **Four vehicle types** — Executive Sedan, Sport Convertible, Mobile Science Lab, Stretch Limousine; each with unique dashboard layout, feature set, and accent color theme
- **Three.js interior** — procedural geometry, plus an authored glTF sedan cabin (`public/models/sedan-cabin.glb`, opt-in via `?gltfInterior=1`)
- **Interactive steering wheel** — A/D keys for steering; Mouse look for viewer direction
- **Animated windshield wipers** — dual wiper sweep on sine curve; toggle via dashboard button
- **Live dashboard gauges** — speedometer, tachometer, fuel level updated from cruise speed
- **Rearview mirror** — reflective glass geometry above dashboard
- **Side mirrors** — high-reflectivity metallic glass (roughness 0.05, metalness 1.0) on door panels
- **Window rain shader** — rain droplets on the windshield glass (road-refracting on WebGPU, shaded in the fallback)
- **Dashboard glow** — emissive instrument cluster driven by speed and audio uniforms
- **Convertible** — open-top variant; Limousine — starfield ceiling; Science Lab — sensor/data displays

### Audio
- **Web Audio API** — `AudioAnalyzer.ts` analyzes radio stream for audio-reactive dashboard glow
- **Trip-aware radio** — after 50 km on the road the cabin radio looks for the best local station (Radio Browser geo search) and fades to it when you have crossed into another country/state; pin (📌) a station to keep it
- **Wind audio** — `WindAudio.ts` synthesizes wind noise that scales with cruise speed

### Accessibility & UX
- **Full keyboard navigation** — every feature reachable without a mouse
- **Configurable shortcuts** — remappable via `useKeyboardShortcuts`
- **ARIA live-region announcements** — `useAnnouncer` fires screen reader updates on navigation
- **Accessibility panel** — UI zoom, high-contrast, reduced motion toggles
- **Welcome modal** — first-run control reference
- **Loading overlay** — granular loading states via `useLoadingState`
- **Snapshot gallery** — capture WebGPU canvas as PNG with metadata sidecar; browsable offline after first visit
- **Offline shell (PWA)** — service worker caches app shell, WGSL shaders, and WASM loader; IndexedDB stores bookmarks, history, tours, and snapshots metadata
- **Storage management** — quota meter and cache controls via the **Offline** toolbar panel
- **Performance stats overlay** — live FPS, GPU frame time, texture upload time (press **P**)
- **Touch input** — gesture look/advance via `useTouchControls`; device-tuned quality presets via `useDeviceDetection`

---

## Offline Mode

Limited offline exploration is supported in three phases (see `docs/archive/feature_expansion_plan.md` §8):

| Phase | Status | What works offline |
|---|---|---|
| **1 — App shell** | ✅ | React bundle, WGSL shaders, WASM loader (`public/service-worker.js`) |
| **2 — Metadata** | ✅ | Bookmarks, history, tours, snapshot gallery (IndexedDB + localStorage mirror) |
| **3 — Route prefetch** | ✅ | Prepare a tour's panorama link graph while online (`src/offline/routePrefetch.ts`); browse/delete it from the Tours and Offline panels |

After one online visit, the app shell loads without network. Open **Offline** in the toolbar to view storage quota, clear cached shell assets, wipe offline metadata, or manage prepared route graphs.

Open a saved tour in the **Tours** panel and click **Prepare offline graph** (while online) to walk its waypoints via `StreetViewService`, collect each panorama's link IDs, and persist them to IndexedDB. Cruise mode and tour playback consult this graph (see `src/offline/routeGraphNavigation.ts`) to pre-warm the likely next panorama when the connection is flaky — the graph never substitutes for a live connection, and no imagery is ever cached. Once offline, the app still shows which panos/links are known; it never fabricates a panorama.

### Google Maps Platform Terms — caching constraints

**Do not cache Google Street View tile imagery or panorama pixels.** The Maps Platform Terms of Service prohibit storing or redistributing Google-hosted map and Street View content outside the permitted API use cases.

This app intentionally:

- **Caches only** same-origin assets (JS/CSS bundles, WGSL, WASM) via the service worker
- **Stores only** user-generated snapshots (canvas captures you take) and app metadata (`panoId`, lat/lng, `imageDate`, tour waypoints, bookmarks)
- **Never caches** responses from `maps.googleapis.com`, `maps.gstatic.com`, or other Google imagery hosts (enforced in `src/offline/swPolicy.ts`)

Live Street View navigation and cruise mode still require an internet connection and a valid Maps API key.

---

## Shared Exploration Sessions (Road Trip)

Open **Road Trip** in the toolbar to explore Street View together: a host drives, guests follow the host's pano + heading/pitch/zoom in real time.

- **Host**: "Start Session (Host)" generates a 6-character room code. Share it (voice, chat, whatever) with guests.
- **Guest**: enter the code and "Join Session (Guest)".
- The room roster (who's in the room) updates live as people join/leave.
- Media is **peer-to-peer WebRTC** — POV state flows directly host→guest over a data channel, never through a server.

### How the room code replaces SDP copy-paste

Earlier versions of this feature required manually copy-pasting base64 SDP blobs between host and guest. That's gone: a short-lived [Supabase Realtime](https://supabase.com/docs/guides/realtime) channel, named after the room code, now carries only the WebRTC *signaling* handshake (SDP offer/answer + trickle ICE candidates) between participants — see `src/services/signaling/signalingClient.ts` and `src/hooks/useSharedSession.ts`. Rooms are pure Realtime channels: nothing is persisted server-side, so a room "expires" the instant everyone leaves it — there's nothing left to clean up.

**What crosses the signaling channel:** SDP + ICE metadata and each participant's `clientId`/`role` only.
**What never crosses it (or the data channel):** Street View tile imagery — only `panoId`, lat/lng, and view angles are synced, consistent with the Maps Platform Terms constraints described above.

### STUN/TURN and connection failures

WebRTC needs to traverse NAT to connect two browsers directly. ICE servers are resolved in [`src/services/signaling/iceServers.ts`](src/services/signaling/iceServers.ts) (consumed by `useSharedSession.ts`): **Google STUN is always included**; optional TURN is added when `REACT_APP_TURN_URL` is set at build time, or `window.TURN_URL` (+ optional `TURN_USERNAME` / `TURN_CREDENTIAL`) in runtime `public/config.js`. Full setup: [`docs/SHARED_SESSIONS.md`](docs/SHARED_SESSIONS.md).

STUN is enough for most home/mobile networks, but two participants both behind symmetric NATs or restrictive corporate firewalls may fail to connect a data channel even though signaling succeeds. When that happens:

- The affected connection retries automatically (up to 5 attempts, ~2s apart) as long as both sides are still in the room.
- After exhausting retries, an error banner explains a TURN server is likely needed.

To add TURN, configure the env vars or `window.TURN_*` keys above (a free/open TURN provider, or a self-hosted [coturn](https://github.com/coturn/coturn)) — do not hardcode credentials in `useSharedSession.ts`.

### Configuring the signaling backend

The Supabase project used for signaling needs its URL + anon/publishable key available at runtime, following the same pattern as the Maps API key:

- Build-time: set `REACT_APP_SUPABASE_URL` / `REACT_APP_SUPABASE_ANON_KEY` (or `VITE_...`) in `.env.local` and rebuild.
- Runtime (no rebuild): edit `window.SUPABASE_URL` / `window.SUPABASE_ANON_KEY` in `public/config.js` on the deployed server.

If neither is configured, "Road Trip" surfaces a clear "signaling connection is not configured" error instead of silently failing — the rest of the app is unaffected either way.

---

## Quick Start

### Requirements

- Node.js 24+ (`.nvmrc`; `package.json` `engines`). `npm run check:toolchain` lists everything a build needs; `docs/BUILD_ENVIRONMENT.md` is the recipe (emsdk `cpp/emsdk.version`, naga-cli, cmake).
- Chrome 113+, Edge 113+, or Firefox Nightly with `dom.webgpu.enabled`
- Google Maps API key with **Maps JavaScript API** and **Street View Static API** enabled (the Static API is used only by the billing-gated rearview feed — see `BILLING_SAFETY_CHECKLIST.md`)

### Setup

```bash
git clone <repo-url>
cd webgpu_streetview
npm install
npm start          # dev server at http://localhost:3000
```

`package-lock.json` is committed. Local setup uses `npm install`; CI and deploy use `npm ci` on Node 24. When changing dependencies, regenerate the lockfile on Node 24 and commit it with the PR.

The Google Maps API key is resolved at runtime from `window.MAPS_API_KEY` (via `public/config.js`) with a build-time fallback from `REACT_APP_MAPS_API_KEY`.

**For local development**, create `.env.local` (gitignored):

```bash
REACT_APP_MAPS_API_KEY=your_dev_key_here
```

`.env.example` lists every build-time variable; **only the keys in `scripts/public-env-keys.json` are inlined into the bundle**, and `npm run build` fails (`scripts/check-build-env-leak.mjs`) if any other `.env` value ends up in `build/`. Never commit `.env*` files other than `.env.example` (the pre-commit hook and CI's gitleaks job enforce it).

Globe View loads Cesium from a CDN on first open. Put your Cesium Ion token in `window.CESIUM_ION_TOKEN` (`public/config.js`) for Ion satellite imagery; without it the app falls back to free CartoCDN tiles (never `tile.openstreetmap.org`, which blocks apps). The token is **not** a build-time variable.

**For production deploys to test.1ink.us / go.1ink.us**, see the full "Production Deployment & Google Maps API Key Setup" section below. The recommended path uses the `MAPS_API_KEY` environment variable with `python deploy.py` so you never need to bake the production key into a commit.

### Build & Deploy (Development)

```bash
npm run build          # production bundle → build/
npm test               # run test suite
npm run verify         # the one gate: typecheck, lint, knip, secret scan, tests, WGSL, C++ goldens
npm run hooks:install  # optional pre-commit secret scan (gitleaks)

# Deploy via Contabo bundle API (credentials from environment — never commit them)
export DEPLOY_TOKEN='...'   # from VPS / storage manager config
MAPS_API_KEY='AIzaSy...' python deploy.py
```

See `.env.deploy.example` for all supported environment variables and `docs/DEPLOY_CHECKLIST.md` for the full pre/post deploy checklist.

Every build records its commit in `build/build-info.json` (also `window.__SV__.build`); `npm run verify:live -- --url https://test.1ink.us/streetview/ --expect-sha <sha> --files` proves what is live. Versioning and tagging: `docs/RELEASING.md`. Sizes of a build: `npm run report:bundle` (baseline in `docs/BUNDLE_BASELINE.md`).

---

## Production Deployment & Google Maps API Key Setup

**The #1 cause of "This page can't load Google Maps correctly" on the live demo is a mismatch between the API key's HTTP referrer restrictions and the actual host (`test.1ink.us` vs `go.1ink.us`).**

The app supports **two ways** to provide the key (priority order):

1. **Runtime (preferred for deploys)**: `window.MAPS_API_KEY` set by `public/config.js` (loaded before the bundle via a `<script>` tag in `index.html`). Change this file on the server or let `deploy.py` generate it — **no rebuild required**.
2. **Build-time fallback**: `REACT_APP_MAPS_API_KEY` or `VITE_MAPS_API_KEY` baked into the JS bundle by Vite during `npm run build`.

### Step-by-step: Creating a Production-Ready Key

1. **Go to Google Cloud Console → APIs & Services → Credentials**
2. **Create a new API key** (or edit an existing one).
3. **Immediately restrict it**:
   - **Application restrictions** → **HTTP referrers (websites)**
     Add **all** hosts you will deploy to (exact patterns matter):
     ```
     https://test.1ink.us/*
     https://go.1ink.us/*
     http://localhost:3000/*
     http://localhost:3001/*
     ```
   - **API restrictions** → **Restrict key**
     - ✅ Maps JavaScript API
     - ✅ Street View Static API (rearview feed only — leave it off if you never enable the rearview)
     - (Disable everything else — nothing in `src/` calls the Directions API)
4. **Enable billing & alerts for the project** (required for production keys):
   - Link a billing account
   - Create a budget alert at $10 / $25 / $50
   - Enable "Prevent overspend" if available
5. **Verify the required APIs are enabled** for the project:
   - Maps JavaScript API
   - Street View Static API (optional, rearview)
6. **(Optional but recommended)** Create separate keys for dev vs. prod with different restrictions.

### Deploying the Key to test.1ink.us / go.1ink.us

**Preferred method (no full rebuild needed):**

```bash
# From the repo root, after `npm run build`
export DEPLOY_TOKEN='...'   # required — from VPS / storage manager (never commit)
MAPS_API_KEY="AIzaSy...your_production_key..." python deploy.py
```

`deploy.py` will:
- Run `scripts/check-deploy-secrets.sh` (refuses deploy if credentials are committed to source)
- Bake the Maps key into `build/static/js/main.*.js` when `MAPS_API_KEY` is set
- Upload the production bundle via the Contabo storage manager API

**GitHub Actions (optional):** trigger **Deploy** workflow manually. Configure repository secrets `DEPLOY_TOKEN` and `MAPS_API_KEY`.

**Alternative (bake at build time):**

```bash
export REACT_APP_MAPS_API_KEY="AIzaSy...your_production_key..."
npm run build
export DEPLOY_TOKEN='...'
python deploy.py
```

### After Deploy — Verification Checklist

- Visit `https://test.1ink.us/streetview/config.js` — you should see your key (not empty, not the placeholder).
- Hard-refresh the demo. The welcome modal should appear and Street View should load cleanly (no Google error watermark in the top-left).
- Open DevTools → Console. There should be **no** `gm_authFailure` or "can't load Google Maps correctly" messages.
- If the error still appears:
  1. Confirm the exact referrer pattern in the GCP key matches what the browser sends (check the Network tab for the maps/api/js request's "Referer" header).
  2. Confirm the GCP project has an active billing account with no payment failures.
  3. Re-deploy with the `MAPS_API_KEY` environment variable set.

### Local Development

```bash
# .env.local  (gitignored — never commit real keys)
REACT_APP_MAPS_API_KEY=AIzaSy...your_dev_key_with_localhost_referrers...
npm start
```

See also:
- `docs/GOOGLE_CLOUD_API_SETUP_GUIDE.md` (detailed GCP console screenshots & billing safety)
- `BILLING_SAFETY_CHECKLIST.md`
- `public/config.js.example`

**Security note**: Never commit real API keys or `DEPLOY_TOKEN` to the repository. Use environment variables locally and GitHub Actions secrets for CI deploys. See `.env.deploy.example`.

---

## Cesium Ion World Terrain (Optional)

Full-screen **Globe View** uses [Cesium](https://cesium.com/) (loaded from a CDN, never npm-bundled). Without a Cesium Ion token it renders a flat ellipsoid globe with free CartoCDN imagery — this always works, no key required. With a token it switches to real Ion **world terrain** (actual elevation data) and Ion world imagery (satellite photography).

The token is **runtime-only** (Ion tokens are client-visible by design, so scope yours to your deploy origins in the Ion dashboard):

1. `window.CESIUM_ION_TOKEN` set by `public/config.js` — no rebuild required. Edit the file on the server, or let `deploy.py` bake it in via the `CESIUM_ION_TOKEN` environment variable.
2. There is deliberately **no** build-time `REACT_APP_CESIUM_ION_TOKEN`: it is not on the public-env allowlist, so a token left in a local `.env` is never inlined into the bundle.

### Getting a token

1. Sign up at [ion.cesium.com](https://ion.cesium.com/tokens) (free tier is sufficient for world terrain + imagery).
2. Create a token, optionally restricted to your production domain(s).

### Deploying the token

```bash
# From the repo root, after `npm run build`
export DEPLOY_TOKEN='...'
CESIUM_ION_TOKEN="your_ion_token..." python deploy.py
```

`deploy.py` bakes the token into `build/static/js/main.*.js` the same way it does for `MAPS_API_KEY` — this is non-fatal if omitted (Globe View simply falls back to the ellipsoid/CartoCDN combination).

**GitHub Actions**: the **Deploy** workflow already passes through a `CESIUM_ION_TOKEN` repository secret if one is configured; add it under repo Settings → Secrets to enable Ion terrain on deploys without any other changes.

### Verifying it worked

- Open **Globe View** (🌍 button) — mountains/valleys should have visible relief instead of a smooth sphere.
- Check the browser console for `[cesiumImagery] Ion terrain/imagery failed` warnings, which indicate the token was rejected and the app fell back to ellipsoid + CartoCDN.

See also `src/services/maps/cesiumImagery.ts` (token resolution + fallback logic) and `docs/DEVELOPER_CONTEXT.md` (why Cesium is CDN-loaded, not npm-bundled).

---

## Controls

### Free Look Mode (default)

| Input | Action |
|---|---|
| Mouse drag | Pan heading and pitch |
| Scroll wheel | Zoom in / out |
| W | Move forward |
| A / D | Turn left / right |
| S | Reverse heading |
| +/- | Increase / decrease zoom |
| R | Reset view |
| Click | Move forward |

### Car Mode

| Input | Action |
|---|---|
| Mouse drag | Head look (independent viewer direction) |
| A / D | Steer car body (rotate vehicle heading) |
| Arrow Keys | Move car (forward / backward / left / right) |
| W / S | Move car forward / backward |
| Shift + Mouse Drag | Steer car via mouse |
| Click Steering Wheel | Temporary mouse-based steering |
| C | Recenter head look to car body (press again to exit car mode) |
| Dashboard wiper button | Toggle wipers |
| Dashboard lights button | Toggle headlights |

### Global Keyboard Shortcuts

| Key | Action |
|---|---|
| C | Recenter Head / Toggle Car Mode |
| B | Toggle Bookmark Panel |
| H | Toggle History Panel / Control Mode |
| P | Toggle Performance Stats |
| Space | Take snapshot |
| 1–5 | Quick view presets |
| Esc | Close open panel |

---

## Project Structure

```
webgpu_streetview/
├── public/
│   ├── index.html
│   ├── images/
│   └── shaders/                   # Linked WGSL (GENERATED from src/shaders/**/*.wesl — npm run gen:shaders)
│       ├── streetview.wgsl        # Pass 1: panorama texture + zoom/pan
│       └── weather-post*.wgsl     # Pass 2: HDR color grading + rain/snow (+ variants)
├── src/
│   ├── App.tsx                    # Thin root: AppProviders + AppShell
│   ├── index.tsx
│   ├── style.css
│   ├── components/
│   │   ├── StreetView.tsx         # Google Maps loader + MutationObserver canvas scraper
│   │   ├── WebGPUCanvas.tsx       # Mounts renderer, drives render loop
│   │   ├── FreeLookInputHandler.tsx # Window-level mouse/keyboard capture (free look)
│   │   ├── CarInputHandler.tsx    # Window-level input for car mode
│   │   ├── Compass.tsx
│   │   ├── BookmarkPanel.tsx
│   │   ├── HistoryPanel.tsx
│   │   ├── SnapshotGallery.tsx
│   │   ├── ColorGradingPanel.tsx  # Live HDR uniform sliders
│   │   ├── VehicleSelector.tsx
│   │   ├── AccessibilityPanel.tsx
│   │   ├── PerformanceStatsOverlay.tsx
│   │   ├── LoadingOverlay.tsx
│   │   └── WelcomeModal.tsx
│   ├── renderer/
│   │   ├── Renderer.ts            # WebGPU device, textures, dual-pass pipeline
│   │   └── types.ts               # RenderMode type
│   ├── car/
│   │   ├── index.ts               # Public car mode API (init/toggle/update/dispose)
│   │   ├── CarInterior.ts         # Three.js procedural interior geometry
│   │   ├── DashboardUI.tsx        # React dashboard overlay
│   │   ├── RearviewMirror.ts
│   │   ├── SelectivePostProcessing.ts
│   │   ├── VehicleManager.ts      # Vehicle type configs
│   │   └── variants/              # ConvertibleMode, LimoAtmosphere, ScienceLabAtmosphere
│   ├── hooks/
│   │   ├── useKeyboardShortcuts.tsx
│   │   ├── useBookmarks.ts
│   │   ├── useLocationHistory.ts
│   │   ├── useSnapshots.ts
│   │   ├── usePerformanceMonitor.ts
│   │   ├── useLoadingState.ts
│   │   ├── useLoadingIntegrations.ts
│   │   ├── useTouchControls.ts
│   │   ├── useDeviceDetection.ts
│   │   ├── useTransition.ts
│   │   └── useVehicleSettings.ts
│   ├── effects/
│   │   ├── PostProcessing.ts
│   │   ├── LightingEffects.ts
│   │   └── WindAudio.ts
│   ├── animation/
│   │   └── PhysicsAnimations.ts   # Spring physics for UI and camera sway
│   ├── audio/
│   │   └── AudioAnalyzer.ts
│   ├── materials/
│   │   └── PBRMaterials.ts        # Three.js PBR material presets
│   ├── shaders/                   # GLSL shaders (inlined for Three.js)
│   │   ├── windowRain.ts
│   │   ├── dashboardGlow.ts
│   │   └── starfield.ts
│   ├── config/
│   │   └── visualPresets.ts       # Low/Medium/High/Ultra presets + auto-detection
│   ├── store/
│   │   └── loadingState.ts
│   └── utils/
│       ├── navigation.ts          # findBestLink() algorithm
│       ├── performance.ts
│       └── memoryProfiler.ts
├── deploy.py                      # Contabo bundle deploy (env vars only — see .env.deploy.example)
├── package.json
├── AGENTS.md                      # AI agent SSOT
└── CLAUDE.md                      # Short pointer to AGENTS.md
```

---

## Architecture Deep Dive

### How Canvas Scraping Works

The Google Maps API renders Street View into internal `<canvas>` elements inside a DOM subtree it manages internally. There is no official API to access this canvas. `StreetView.tsx` sets up a `MutationObserver` on the panorama container, collects every `<canvas>` it finds, sorts them by pixel area, and selects the largest one that exceeds 256×256 pixels as the active panorama canvas. This reference flows up through `StreetViewProvider` → `WebGPUCanvas.tsx` → `Renderer.ts`, which uploads it every frame with `copyExternalImageToTexture`.

**Risk**: Any Google Maps DOM restructure will silently break canvas detection. Symptom: black WebGPU canvas.

### WebGPU Render Pipeline

**Pass 1** — `streetview.wgsl`
- Source: Google Maps canvas → `copyExternalImageToTexture` → `rgba8unorm` GPU texture
- Vertex shader: fullscreen triangle-strip (no geometry buffer)
- Fragment shader: samples texture with zoom + pan uniforms `[time, zoom, panX, panY]`; UV wraps horizontally, clamps vertically
- Output target: `rgba16float` intermediate HDR texture

**Pass 2** — `weather-post.wgsl`
- Source: HDR intermediate texture
- Fragment shader: color grading chain (vibrance → saturation → contrast → temperature/tint → exposure), then procedural rain + snow composited additively
- Output target: swap-chain surface (screen)

The intermediate HDR texture is lazily created and resized in `ensureIntermediateTexture()` when canvas dimensions change.

### No WebGL2 fallback

WebGPU is **required** for the weather/graphics path. A failed boot probe hard-fails with a blocking overlay (`window.webgpuProbe` records browser brand, adapter, and reason). There is no live WebGL2 weather backend (`?renderer=webgl` still probes WebGPU). SDR GLSL for tests lives in `src/renderer/webgl/weatherReference.glsl.ts`.

Runtime breadcrumbs: `window.rendererType`, `window.usingWebGPU`, `window.usingWebGL`, `window.rendererFallbackReason`, and `window.webgpuProbe`.

See [Renderer Fallback and Debugging](docs/RENDERER_FALLBACK.md) for parity notes and WebGL -> WebGPU porting guidance.

### Navigation Algorithm (`findBestLink`)

`findBestLink(panorama, direction, currentHeading)` in `src/wasm/navigation.ts`:

1. Maps `direction` to a heading offset: forward=0°, right=90°, backward=180°, left=270°
2. Iterates `panorama.getLinks()` entries, computes angular distance to target with wrap-around
3. Returns the link within 45° of target, or `null` if none qualify

Cruise mode calls this every few seconds to automatically advance. Small math errors here cause users to walk backwards or loop — be careful modifying this function.

### Car Mode Rendering

Car mode runs a separate Three.js WebGL render loop on a transparent canvas layered above the WebGPU output. `CarInterior.ts` builds all geometry procedurally using `THREE.BoxGeometry`, `THREE.CylinderGeometry`, and custom `THREE.Shape` extrusions — no external GLTF/OBJ files. `DashboardUI.tsx` is a React overlay in normal DOM on top of both canvases; its buttons call functions exported from `src/car/index.ts` without going through App-level React state.

### Quality Preset Auto-Detection

`detectRecommendedQuality()` in `src/config/visualPresets.ts` scores the device:

| Signal | Points |
|---|---|
| RAM >= 8 GB (`navigator.deviceMemory`) | +3 |
| CPU cores >= 8 | +3 |
| WebGPU available | +1 |
| High pixel ratio (>2) | -1 |
| Mobile user-agent | -2 |

Score >= 7 → Ultra, >= 5 → High, >= 3 → Medium, else → Low.

---

## Shader Reference

Shaders are written in WESL under `src/shaders/` (shared helpers in `lib/` and
`weather/`, imported rather than copied) and linked at build time into the
plain WGSL files in `public/shaders/` that the renderer fetches — see
AGENTS.md §6b. Edit the `.wesl`, then `npm run gen:shaders`.

### `public/shaders/streetview.wgsl` — uniforms

```wgsl
@group(0) @binding(2) var<uniform> uniforms: vec4<f32>;
// .x = time (seconds)
// .y = zoom  (1.0 = normal)
// .z = panX  (heading / 360)
// .w = panY  (pitch+90 / 180)
```

Outputs to `rgba16float`.

### `public/shaders/weather-post.wgsl` — uniform layout

```
Index  Field            Range / Notes
  0    vibrance         color grading
  1    saturation
  2    contrast
  3    exposure
  4    temperature
  5    tint
  6    time             seconds, loops at 10000
  7    rainIntensity    0–2
  8    snowIntensity    0–2
  9    wind             -1.0 (left) to +1.0 (right)
 10    speed            0.5–2.0 global animation speed
11-15  padding
```

---

## Known Limitations

| Issue | Detail |
|---|---|
| WebGPU required | Chrome 113+ / Edge 113+. Boot probe hard-fails (blocking overlay) if unavailable — no live GL weather. |
| Canvas scraping fragility | Google Maps DOM changes will silently break the canvas feed. |
| Input hijacking | `FreeLookInputHandler` / `CarInputHandler` are window-scoped. All UI overlays must call `e.stopPropagation()`. |
| Mobile | WebGPU on mobile is limited; full car mode requires desktop or high-end tablet. |
| No live Street View offline | Panorama tiles are not cached (Maps ToS). Offline mode covers the app shell, saved snapshots, and metadata only. |
| API key exposure | Prefer runtime `public/config.js` + deploy-time injection. Never commit real keys. |
| API rate limits | The Maps JavaScript API and the (opt-in) Street View Static rearview feed have quotas and billing — see `BILLING_SAFETY_CHECKLIST.md`. |

---

## Browser Support

| Browser | Version | Status |
|---|---|---|
| Chrome | 113+ | Full support |
| Edge | 113+ | Full support |
| Firefox Nightly | latest | Enable `dom.webgpu.enabled` in about:config |
| Safari | TBD | WebGPU implementation in progress |
| Mobile browsers | varies | Limited; mobile UI fallback active |

---

## Development Reference

### Adding a New Shader Effect

1. Create `src/shaders/my-effect.wesl` (import shared helpers from `lib/` / `weather/`), add `"my-effect": {}` to `src/shaders/shaders.manifest.json`, and run `npm run gen:shaders` — it writes `public/shaders/my-effect.wgsl`
2. Add `createMyEffectPipeline()` in `Renderer.ts` — fetch shader, build `GPURenderPipeline`
3. Insert a new render pass in `renderStreetView()` at the correct point in the chain
4. Add a boolean toggle to `visualPresets.ts` to disable it at lower quality tiers

### Adding a New UI Panel

1. Create component in `src/components/MyPanel.tsx`
2. Add open/close state in `src/app/useAppPanels.ts` and wire the toggle from `ConnectedChrome`
3. Register shortcut in `useKeyboardShortcuts.tsx`
4. Add `e.stopPropagation()` on **all** mouse and keyboard events inside the panel

### Adding a New Vehicle

1. Add entry to `VEHICLES` record in `src/car/VehicleManager.ts`
2. Implement variant class in `src/car/variants/` if needed
3. Export from `src/car/variants/index.ts`
4. Add option to `VehicleSelector.tsx`

### Debugging Checklist

| Symptom | Likely Cause | Where to look |
|---|---|---|
| Black screen | Canvas detection failed | StreetView.tsx console logs |
| Panorama frozen | `copyExternalImageToTexture` error | Renderer.ts try/catch |
| Navigation loops | `findBestLink` angle math | navigation.ts |
| Camera spins on UI click | Missing `stopPropagation` | New component's event handlers |
| WebGPU unavailable | Old browser or non-HTTPS | `navigator.gpu` in console |
| Car mode invisible | Three.js canvas z-index | CarInterior.ts canvas style |

---

## Documentation Files

| File | Contents |
|---|---|
| `AGENTS.md` | AI agent SSOT — commands, danger zones, architecture |
| `CLAUDE.md` | Short pointer to AGENTS.md |
| `docs/DEVELOPER_CONTEXT.md` | Architecture deep-dive, complexity hotspots, data flows |
| `docs/SHARED_SESSIONS.md` | WebRTC rooms, STUN/TURN via `iceServers.ts` |
| `docs/GRAPHICS.md` | Graphics pipeline — weather/atmosphere looks, cohesion model, camera FX |
| `docs/FLAGS.md` | Every `?flag` URL parameter (generated from `src/config/flags.ts`) |
| `docs/archive/` | Historical plans, task specs and PR bodies — not current |

---

## Dependencies

| Package | Version | Purpose |
|---|---|---|
| react | 19.1.1 | UI framework |
| react-dom | 19.1.1 | DOM renderer |
| three | 0.180.0 | 3D car interior (WebGL + `three/webgpu`) |
| suncalc | ^1.9.0 | Sun/moon position for auto-night |
| @supabase/supabase-js | ^2.111.0 | Signaling relay for shared sessions |
| typescript | ~5.9.3 | Type checking (`tsc -b`) |
| Vite | ^7.3.7 | Build tooling |
| Vitest | ^3.2.7 | Unit tests (node env by default, jsdom per file) |

`package.json` is the source of truth. Test libraries, `@types/*` and `@webgpu/types` are devDependencies. `npm run knip` fails on unused files and dependencies.

---

## Contributing

```bash
git checkout -b claude/my-feature-<session-id>
# make changes
git commit -m "feat: describe what and why"
git push -u origin claude/my-feature-<session-id>
# open pull request
```

Code conventions: TypeScript strict mode, functional components with hooks, no `any`, `e.stopPropagation()` on all overlay events, cleanup in every `useEffect` that registers timers or observers.

---

## License

[Specify license here]

---

**Status**: Active Development | **Version**: 0.1.0 | **Last Updated**: March 2026
