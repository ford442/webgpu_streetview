# WebGPU StreetView — AI Agent Documentation

## Project Overview

**1ink.us Streetview** is a WebGPU-accelerated Google Maps Street View viewer that creates an immersive, interactive navigation experience. The application scrapes the Street View panorama from a hidden Google Maps canvas and renders it using a custom WebGPU shader pipeline, enabling HDR post-processing effects (color grading, rain, snow, fog, volumetric light shafts, lens flare, heat shimmer, chromatic aberration, dust particles, humidity haze) that are impossible through the native Maps API alone. It also layers a fully procedural Three.js car interior on top for a virtual road-trip cockpit.

### Core Purpose
The application acts as a custom renderer wrapper around the Google Maps JavaScript API. By capturing the panoramic view from a hidden Google Maps canvas and rendering it onto a WebGPU canvas, the architecture allows for GPU-accelerated rendering, real-time weather effects, and a dual-pass HDR pipeline.

### Live Deployment
- **URL**: https://test.1ink.us/streetview
- **Deployment Target**: 1ink.us via Contabo bundle API (`deploy.py` + `DEPLOY_TOKEN`)

---

## Technology Stack

| Layer | Technology | Version |
|-------|------------|---------|
| Frontend Framework | React | 19.1.1 |
| Language | TypeScript | ~5.9.3 |
| Build Tool | Vite 7 + Vitest 3 | `build.target` = the WebGPU floor (Chrome/Edge 113, Firefox 141, Safari 26) |
| Rendering API | WebGPU | Native browser API |
| 3D Overlay | Three.js | 0.180.0 (pinned) |
| Shader Language | WGSL | WebGPU Shading Language |
| Maps Integration | Google Maps JavaScript API | Weekly |
| State Management | React Context + Hooks; hot POV in `src/state/povStore.ts` | Provider pattern; POV is an external store (see *State Management*) |
| Testing | Vitest + React Testing Library | jest-dom |
| Globe Integration | Cesium (CDN-loaded, no npm dep) | 1.140.0 |
| Additional | suncalc (auto-night), @supabase/supabase-js (signaling) | Various |

### Browser Support
- **Production**: `>0.2%, not dead, not op_mini all`
- **Development**: Last 1 Chrome, Firefox, Safari versions
- **WebGPU Required**: Chrome/Edge 113+, Firefox Nightly (with `dom.webgpu.enabled`)

---

## Build, Test, and Deploy Commands

> **Always `npm ci` in a clean or unfamiliar environment — never `npm install`.**
> A partial install does not fail loudly; it fails as dozens of type errors that
> look like application bugs. Missing `vite`/`vitest` removes the ambient types
> that declare the `*.module.css` wildcard and the jest-dom matchers, so `tsc`
> reports hundreds of errors across unrelated files (verified: deleting `vitest`
> alone takes `npm run typecheck` from 0 errors to ~1370). `npm run check:install`
> diagnoses this in one line, and runs automatically before `typecheck` and `test`.

```bash
# Clean-environment install — exactly the lockfile, stale trees removed.
npm ci

# Local incremental install. CI / deploy always use `npm ci` on Node 24.
# package-lock.json is committed — always include lockfile changes in dependency PRs.
npm install

# Verify node_modules matches package.json (auto-runs before typecheck/test)
npm run check:install

# Import layers, cycles, lazy chunk entries (also part of `npm run verify`; --report writes build/architecture-report.html)
npm run check:architecture

# Start development server (port 3000)
npm start

# Create production build (outputs to build/)
npm run build

# Run unit tests once (Vitest)
npm test

# Watch mode
npm run test:watch

# THE ONE GATE — typecheck + lint + knip + secret scan + unit tests + WGSL (naga) + C++ goldens (if cmake).
# Run this before pushing; CI runs the same thing. `-- --fast` skips tests and C++.
npm run verify

# Typecheck (tsc -b: app, tests, vite/playwright configs, e2e, scripts)
npm run typecheck

# Playwright E2E (keyless smoke vs full/keyed — see Testing Strategy)
npm run test:e2e:smoke
# REACT_APP_MAPS_API_KEY=... npm run test:e2e:keyed

# C++ WASM algorithms — native host build + golden tests (no emcc, no browser)
npm run test:cpp
npm run test:cpp:asan       # same, with ASan + UBSan
npm run lint:cpp            # clang-format check + clang-tidy
npm run build:wasm:update   # rebuild with the pinned emcc and copy into public/wasm/
npm run check:wasm-abi      # generated ABI current; binaries match abi.h by signature
```

### Deployment
```bash
# 1. Build production bundle
npm run build

# 2. Deploy (credentials from environment — never commit)
export DEPLOY_TOKEN='...'
MAPS_API_KEY='AIzaSy...' python deploy.py
# Uploads build/ via Contabo storage manager → test.1ink.us or go.1ink.us
```

Env notes: only the keys in `scripts/public-env-keys.json` are inlined into the bundle and reach `src/` only as `import.meta.env.VITE_PUBLIC_*` (`REACT_APP_X` / `VITE_X` collapse to `VITE_PUBLIC_X`, set in `vite.config.ts`; typed in `src/vite-env.d.ts`). `envPrefix` is that same opt-in `VITE_PUBLIC_`, so nothing else is inlined. Asset URLs use `PUBLIC_URL` from `src/config/publicUrl.ts` (`import.meta.env.BASE_URL`); ESLint forbids `process.env` under `src/` (tests excepted). Adding a key: list it in `public-env-keys.json`, declare it in `vite-env.d.ts`. `scripts/check-build-env-leak.mjs` (run by `verify-build.sh`) fails the build if any other `.env` value shows up in `build/`. Put a dev key in `.env.local` (`REACT_APP_MAPS_API_KEY` or `VITE_MAPS_API_KEY`); `.env.example` / `.env.deploy.example` are the only tracked env files. Runtime `public/config.js` / `MAPS_API_KEY` deploy bake still win for production. The Cesium Ion token is runtime-only (`window.CESIUM_ION_TOKEN`).

URL flags (`?hdr`, `?cabin`, `?portal`, `?no_gpu_compute`, …) are declared once in `src/config/flags.ts` and parsed only there — one grammar (`1|true|on|yes` / `0|false|off|no`, bare presence = true, case-insensitive). The table is generated into [`docs/FLAGS.md`](docs/FLAGS.md) (`npm run gen:flags-doc`); `flags.test.ts` fails on drift or on any other `location.search` / `new URLSearchParams(<string>)` under `src/`.
---

## Import Layers

`src/` is layered, and the layering is checked: `npm run check:architecture` (part of `npm run verify`) runs dependency-cruiser over `scripts/architecture.json`. A layer may import **itself and the layers below it** — type-only imports follow the same rule — and the graph must have no cycle, even a type-only one. Where code goes: put it in the lowest layer that can own it; when a lower layer needs a shape a higher one defines, move the shape down (`types/`, `config/`, `wasm/types.ts`, `debug/probeTypes.ts`), do not import up.

<!-- layers:begin (generated by scripts/gen-structure-doc.mjs — edit scripts/architecture.json) -->
| # | Layer | Folders | What lives here | May import |
|---|---|---|---|---|
| 5 | **ui** | `hooks/`, `components/`, `views/`, `app/` | React: hooks, components, views, the app shell. | itself, foundation, state, engine, car |
| 4 | **car** | `car/` | The cabin: lazy car runtime, cabin renderer, input. | itself, foundation, state, engine |
| 3 | **engine** | `renderer/`, `audio/`, `xr/`, `runtime/`, `services/`, `search/`, `trip/`, `offline/` | GPU, audio, XR, capability manifest, Maps/routing services, offline trips. | itself, foundation, state |
| 2 | **state** | `state/`, `debug/` | External stores and the debug surface (window globals, probe shapes). | itself, foundation |
| 1 | **foundation** | `wasm/`, `config/`, `types/`, `shaders/` | Pure data, constants, the numeric layer. Imports nothing above. | itself only |

**Packages** — a higher layer imports these only through their public entry (`only-through-entry-*` rule):

| Folder | Entries | Notes |
|---|---|---|
| `wasm/` | `index.ts`, `navigation.ts`, `graph.ts`, `types.ts`, `useWasmModule.ts`, `abi.generated.ts` | The loader plus its typed facades. abi.ts / marshal.ts / bindExports.ts are internal. |
| `state/` | `index.ts` | Every external store. |
| `renderer/` | `index.ts` | What the cabin and the UI use of the road renderer: backend, probes, registries, stats stores. Does not export the lazy entries (SemanticController, WebGL2FallbackRenderer). |
| `car/` | `index.ts`, `eager.ts` | eager.ts is safe from main-bundle code. index.ts is the lazy-side API: it re-exports carModeRuntime, so only code the lazy car chunk reaches may import it (scripts/check-architecture.mjs enforces). |
<!-- layers:end -->

- **Public entries.** `wasm/`, `state/`, `renderer/` and `car/` are packages: a higher layer imports them through `index.ts` (car: `eager.ts` from code that ships in the main chunk, `index.ts` only from lazy-chunk code), never a deeper file. Missing something? Add a pure re-export line to the entry. The entries are deliberately not knip entries, so a dead re-export is reported.
- **No `utils/`.** Helpers live with the layer that owns them (geodesy in `wasm/navigation.ts`, Maps helpers in `services/maps/`, capture/export in `services/capture/`, probes in `debug/`).
- **`window` globals** are typed by the module that publishes them (`declare global` beside the publisher); `app/svGlobals.ts` (`window.__SV__`) sits at the top and only reads them. `debug/` imports nothing above `state/`.
- **TypeScript projects** mirror the layers: `tsconfig.layer-<name>.json` per layer (declaration-only composite projects), `tsconfig.app.json` on top, so `tsc -b` re-checks only the layer you changed and what depends on it. Touch a file in `src/car/` and run `npx tsc -b --verbose`: `foundation`, `state` and `engine` report *up to date*; `car` rebuilds, and the layers above it only when `car`'s public types changed. `exactOptionalPropertyTypes` is on per project for `foundation`, `state` and `engine` (the old `check-strict-optional` re-run is gone); `car` and the UI layer have not been ratcheted yet.
- **Lazy chunks** have contracts in `scripts/chunks.json` (entry, gzip budget, forbidden modules, single-instance modules). The source check fails when a lazy entry is statically reachable from `src/index.tsx` or an `import()` has no contract; `vite build` writes `build/chunk-graph.json` (module → chunk) and `scripts/verify-build.sh` fails when a forbidden module lands in a chunk (`onnxruntime-web` / `cesium` in main, `three/webgpu` in the car runtime, a singleton duplicated). Add a contract when you add an `import()`.
- Tests are exempt from the layer rules (they build fixtures across layers) but not from `no-circular`.

## Project Structure

<!-- structure:begin (generated by scripts/gen-structure-doc.mjs — edit scripts/structure-doc.json) -->
```
webgpu_streetview/
├── public/                          # Static assets (not bundled by Vite)
│   ├── images/                      # Static images
│   └── shaders/                     # Linked WGSL the renderer fetches (GENERATED by `npm run gen:shaders` from src/shaders/**/*.wesl — never edit)
│       ├── streetview.wgsl          # Pass 1: panorama → HDR intermediate
│       ├── weather-post.wgsl        # Pass 2: HDR + weather/color grading → screen (default variant; `.dual_source` / `.hdr_grade` siblings)
│       ├── cabin-composite.wgsl     # Pass 3: car-mode cabin texture over the road frame
│       ├── weather-post-compute.wgsl # Compute pipeline variant of weather post-process (`.hdr_grade` sibling)
│       └── transition-*.wgsl        # GPU panorama transitions (fade, zoom, zoom-blur, zoom-chromatic)
├── src/
│   ├── App.tsx                      # Thin root: AppProviders + AppShell (<200 LOC)
│   ├── app/                         # App composition layer (extracted from App.tsx)
│   │   ├── AppProviders.tsx         # StreetView + ViewMode + Environment provider stack
│   │   ├── AppShell.tsx             # Layout + mount composition only (≤~350 LOC)
│   │   ├── shell/                   # Colocated chrome / stage UI modules
│   │   │   ├── ConnectedChrome.tsx  # Toolbar + feature panels + globe; reads panels/env/view mode itself
│   │   │   ├── OfflineStatusToast.tsx
│   │   │   └── StreetViewStage.tsx  # Scraper + WebGPU + MainView + loading overlay
│   │   ├── useAppPanels.ts          # Live / snapshot views of state/panelsStore
│   │   ├── useAppTelemetry.ts       # Performance overlay + memory profiler (sampled only while open)
│   │   ├── useMapsBootstrap.ts      # Maps key resolution, auth recovery, gm-err suppressor
│   │   ├── useSharedSessionSync.ts  # Host 10Hz broadcast + guest teleport/POV apply
│   │   ├── useRadioAudio.ts         # Free-look radio Audio + Web Audio graph
│   │   ├── useHistoricalExperience.ts # Timeline + comparison wiring
│   │   ├── useTourBindings.ts       # getCurrentPOV + TourPanel prop bag
│   │   ├── useAppAccessibility.ts   # A11y settings + body class toggles
│   │   ├── useAppConnection.ts      # Welcome/connected + canvas/WebGPU readiness
│   │   ├── sharedSessionSync.ts     # Pure host snapshot / guest-apply helpers
│   │   ├── cruiseHops.ts            # Hops per cruise tick: gear in car mode, 1 on a routed drive in free look
│   │   ├── historicalExperience.ts  # Pure historical after-label helper
│   │   ├── mapsKeyUtils.ts          # Pure Maps key normalization / resolution helpers
│   │   ├── mapsLoadingOverlay.ts    # Pure LoadingOverlay state derivation
│   │   ├── index.ts                 # Barrel exports
│   │   └── svGlobals.ts             # window.__SV__ over every probe global (each typed by its publisher)
│   ├── debug/                       # Typed window globals
│   │   ├── unhandledRejection.ts    # Counts unhandled rejections onto __SV__.errors + backend chip
│   │   ├── windowAccess.ts          # readWindowProperty / writeWindowProperty — the only `window as` cast; `?debug`
│   │   ├── probeTypes.ts            # Probe shapes a lower layer must name (cabin probe)
│   │   └── memoryProfiler.ts        # Heap usage tracking (performance overlay)
│   ├── offline/                     # PWA shell + IndexedDB metadata (Phase 1–3 offline mode)
│   │   ├── serviceWorkerRegistration.ts
│   │   ├── swPolicy.ts              # Cache rules (never cache Google imagery); cache-name prefixes
│   │   ├── offlineStore.ts          # IndexedDB stores
│   │   ├── offlinePersistence.ts    # localStorage ↔ IndexedDB mirror
│   │   ├── storageEstimate.ts       # navigator.storage.estimate helpers
│   │   ├── routePrefetch.ts         # Phase 3 route graph scaffold
│   │   └── index.ts
│   ├── index.tsx                    # React 18+ createRoot entry point
│   ├── style.css                    # Global styles
│   ├── views/                       # Top-level view routing
│   │   ├── MainView.tsx             # Switches FreeLookView ↔ CarModeView based on viewMode
│   │   ├── FreeLookView.tsx         # Free-look street view mode
│   │   └── CarModeView.tsx          # Car interior mode
│   ├── components/                  # React components
│   │   ├── StreetView.tsx           # Google Maps loader + canvas scraper (promotes via mapsCanvasSource)
│   │   ├── WebGPUCanvas.tsx         # Mount/unmount shell for the renderer + FrameDriver (no rAF)
│   │   ├── FreeLookInputHandler.tsx # Window-level mouse/keyboard for free look
│   │   ├── CarInputHandler.tsx      # Window-level input for car mode (3 control modes)
│   │   ├── Compass.tsx              # Cardinal direction overlay
│   │   ├── WelcomeModal.tsx         # Startup welcome modal
│   │   ├── LoadingOverlay.tsx       # Granular loading states UI
│   │   ├── BookmarkPanel.tsx        # Saved locations panel with cloud sync
│   │   ├── HistoryPanel.tsx         # Breadcrumb location history
│   │   ├── SnapshotGallery.tsx      # Canvas capture gallery
│   │   ├── ColorGradingPanel.tsx    # HDR uniform sliders
│   │   ├── WeatherPanel.tsx         # Rain/snow/wind/fog/time-of-day controls
│   │   ├── AccessibilityPanel.tsx   # A11y settings panel
│   │   ├── PerformanceStatsOverlay.tsx # Live FPS (perfStore) / GPU pass timings
│   │   ├── GlobeView.tsx            # Cesium globe mount + viewer lifecycle
│   │   ├── CoverageMap.tsx          # Street View coverage map (Google / Cesium toggle), lazy; billing in BILLING_SAFETY_CHECKLIST.md
│   │   ├── coverageMap/             # Google top-down map + Cesium pano-graph scene
│   │   ├── globe/                   # Camera flights, input, journey, POI/autopilot
│   │   └── ScoutCard.tsx            # Location scout UI
│   ├── renderer/
│   │   ├── Renderer.ts              # WebGPU orchestrator: device, dual-pass pipeline, transitions
│   │   ├── frameDriver.ts           # The frame loop (xr/frameClock), weather packing, render-scale budget
│   │   ├── frameSource/             # FrameSource + MapsCanvasSource: the one canvas change detector / fingerprint
│   │   ├── perfStore.ts             # FPS / frame-time external store (FrameRateMeter)
│   │   ├── framePasses/             # Ordered FramePass registry (one uniform buffer per pass)
│   │   ├── gpuPipelineFactory.ts    # The only shader-module / pipeline constructor
│   │   └── types.ts                 # RenderMode type
│   ├── car/                         # Three.js car interior system
│   │   ├── index.ts                 # Public car mode API (init/toggle/update/dispose)
│   │   ├── carModeRuntime.ts        # Façade — re-exports runtime/ by name (the API contract)
│   │   ├── runtime/                 # Car-mode singleton, split by what it touches
│   │   │   ├── state.ts             # The ONE owner of carModeState / leverHandlers
│   │   │   ├── lifecycle.ts         # init / toggle / per-frame update / dispose
│   │   │   ├── cabinControls.ts     # Wiper stalk, gear, steering, seat, zoom FOV
│   │   │   ├── vehicleSwitch.ts     # Vehicle type + convertible roof/wind/tint
│   │   │   ├── telemetryBridge.ts   # App → cabin feeds (location, weather, gauges, lamps)
│   │   │   ├── mirror.ts            # Rearview / vanity glass (billable imagery)
│   │   │   └── interaction.ts       # Pointer hit-testing against cabin meshes
│   │   ├── CarInterior.ts           # Procedural interior geometry
│   │   ├── DashboardUI.tsx          # React dashboard overlay
│   │   ├── DashboardLayout.tsx      # Dashboard zone layout primitives
│   │   ├── Controls.tsx             # Dashboard buttons / sliders
│   │   ├── RearviewMirror.ts        # Rear-view glass (true Static feed, else honest unavailable)
│   │   ├── rearViewFeed.ts          # Throttled/budgeted Street View Static rear imagery (billable)
│   │   ├── SelectivePostProcessing.ts # Post-process settings manager
│   │   ├── VehicleManager.ts        # Vehicle configs (sedan, convertible, science-lab, limousine)
│   │   ├── vehicle/                 # The vehicle model's handle (WASM veh_*): 120 Hz accumulator, hop → target speed, telemetry store — docs/VEHICLE.md
│   │   ├── theme.ts                 # Car interior theme tokens
│   │   ├── interior/                # Low-level interior building blocks
│   │   │   ├── GeometryFactory.ts
│   │   │   ├── MaterialFactory.ts
│   │   │   ├── LightingBuilder.ts
│   │   │   ├── LODManager.ts
│   │   │   ├── performance.ts       # Cabin GPU profiles, LOD, texture optimisation (applyPerformanceProfile)
│   │   │   ├── InteractionHelper.ts
│   │   │   ├── DigitalClock.ts      # Dash clock: pano-local HH:MM:SS + zone name, upload-gated
│   │   │   ├── PostProcessingManager.ts
│   │   │   └── PerformanceProfiler.ts
│   │   ├── ui/                      # Reusable car dashboard UI primitives
│   │   │   ├── AudioVisualizer.tsx
│   │   │   └── icons.ts
│   │   └── variants/                # Vehicle-specific scene plugins (share interiorGroup — never a second renderer)
│   │       ├── ConvertibleMode.ts
│   │       ├── convertible/
│   │       │   └── WindParticleSystem.ts
│   │       ├── limousine/
│   │       │   └── LimoAtmospherePlugin.ts
│   │       ├── scienceLab/
│   │       │   └── ScienceLabAtmosphere.ts
│   │       └── index.ts
│   ├── hooks/                       # Custom React hooks + providers
│   │   ├── index.ts                 # Barrel export
│   │   ├── useStreetView.tsx        # StreetViewProvider: panorama, heading, pitch, zoom, advance, isTransitioning
│   │   ├── useViewMode.tsx          # ViewModeProvider: viewMode (freelook/car), carHeading, controlMode
│   │   ├── useEnvironmentSettings.tsx # EnvironmentSettingsProvider: weather, color grading, time of day
│   │   ├── useKeyboardShortcuts.tsx # Global shortcuts + accessibility helpers (useAnnouncer, useFocusTrap, SkipLink)
│   │   ├── useBookmarks.ts          # localStorage + cloud bookmark sync
│   │   ├── useLocationHistory.ts    # Visited panorama trail
│   │   ├── useSnapshots.ts          # Canvas snapshot management
│   │   ├── useVehicleSettings.ts    # Vehicle preference persistence
│   │   ├── useTransition.ts         # Animation / easing utilities
│   │   ├── useDeviceDetection.ts    # Mobile / capability detection
│   │   ├── useGlobeMode.ts          # Cesium globe state
│   │   ├── useAutoNight.ts          # Real-clock sun/moon → nightIntensity (mounted by app/AutoNightDriver.tsx)
│   │   ├── useAdvanceSafe.ts        # Safe navigation with panorama-ready guards
│   │   ├── usePanoramaCache.ts      # Panorama pre-fetch cache
│   │   └── __tests__/               # Hook tests (mobile.test.tsx)
│   ├── audio/
│   │   ├── AudioAnalyzer.ts         # Radio stream Web Audio analysis
│   │   ├── WindAudio.ts             # Procedural wind audio (off while the cabin engine runs)
│   │   └── carAudioGraph.ts         # The car's shared AudioContext graph
│   ├── shaders/                     # Shader sources: WESL entries (*.wesl → public/shaders) + GLSL inlined for Three.js
│   │   ├── shaders.manifest.json    # Linked entries and their variant conditions (scripts/gen-shaders.mjs)
│   │   ├── lib/                     # Pass-agnostic WESL: noise, scene depth (struct, bindings, readers)
│   │   ├── weather/                 # Weather post-process WESL shared by the fragment + compute paths (bindings/accessors, effects)
│   │   └── dashboardGlow.ts
│   ├── state/                       # External stores (createStore + useStore): pov, cabin head, trip, depth, …
│   │   ├── createStore.ts           # get/set/subscribe + useStore via useSyncExternalStore
│   │   └── panelsStore.ts           # Which chrome panels are open (toolbar, shortcuts, panels subscribe)
│   ├── config/
│   │   ├── visualPresets.ts         # Low/Medium/High/Ultra quality + auto-detect
│   │   ├── flags.ts                 # Typed URL-flag registry + the only query-string parser
│   │   ├── lookPacks.ts             # Named looks
│   │   ├── carSpatialModel.ts       # Cabin world model + head clamps (pure; state/, xr/, audio/ and car/ share it)
│   │   └── worldAxes.ts             # World-axis conventions shared by renderer and cabin
│   ├── services/
│   │   ├── routing/                 # Routed road trip (see *Routed Road Trips*)
│   │   │   ├── RouteProvider.ts     # Provider interface + honest RouteError kinds
│   │   │   ├── osrmProvider.ts      # Default OSRM-compatible provider (GeoJSON, steps)
│   │   │   ├── routingConfig.ts     # window.ROUTING_ENDPOINT → provider
│   │   │   ├── routeGeometry.ts     # ActiveRoute: resample, projection, step along-track (WASM)
│   │   │   ├── routeFollow.ts       # Pure per-hop decisions: follow / re-snap / arrived
│   │   │   ├── tripController.ts    # plan → drive → arrive; the cruise route guide
│   │   │   ├── routeLink.ts         # ?route= encode/decode
│   │   │   └── routeStats.ts        # Route length stats via WASM batch_haversine
│   │   ├── maps/
│   │   │   ├── callBudget.ts        # Session call meter (every getPanorama / place search)
│   │   │   └── cesiumImagery.ts     # Globe imagery/terrain resolution (Ion token → CartoCDN fallback)
│   │   ├── conditions/
│   │   │   └── openMeteo.ts         # Live local conditions (opt-in)
│   │   ├── radio/
│   │   │   └── tripRadio.ts         # When the cabin radio follows the trip
│   │   ├── radioBrowserService.ts   # Radio station lookup (geo search first)
│   │   ├── storageApi.ts            # Cloud storage API client
│   │   └── geo/
│   │       ├── geoTimeUtils.ts      # Sun/moon position, time-of-day colors
│   │       ├── localTime.ts         # HH:MM:SS in an IANA zone (Intl, DST-correct)
│   │       ├── panoTimeZone.ts      # Offline lat/lng → IANA zone (lazy tz-lookup chunk)
│   │       └── elevation.ts         # Dash elevation: Open-Meteo, one request per ~110 m cell
│   ├── wasm/
│   │   ├── navigation.ts            # findBestLink() + angle math + haversine
│   │   └── navigation.test.ts       # Unit tests for navigation math
│   ├── runtime/
│   ├── search/
│   ├── trip/
│   ├── types/
│   └── xr/
├── build/                           # Production build output
├── deploy.py                        # Contabo bundle deploy: parts, index.html last (reads DEPLOY_TOKEN from env)
├── package.json
├── tsconfig.json
├── .env.example                     # Build-time env template (real values: untracked .env.local)
├── .env.deploy.example              # deploy.py environment template
├── knip.json                        # Unused file / dependency policy (CI)
├── tsconfig.{base,layer,layer-*,app,test,node,scripts}.json # + e2e/tsconfig.json; root tsconfig.json is the tsc -b solution
├── CLAUDE.md                        # AI quick-reference (danger zones)
├── docs/
│   ├── DEVELOPER_CONTEXT.md         # Architecture deep-dive
│   ├── BUILD_ENVIRONMENT.md         # Reproducible toolchain (Node 24, emcc 6.0.6, naga, cmake), build identity, hosting headers
│   ├── BUNDLE_BASELINE.md           # 1.0 release bundle-size baseline (npm run report:bundle)
│   ├── RELEASING.md                 # Version scheme (SemVer, -rc.N) and how an RC is cut
│   ├── FLAGS.md                     # Generated URL flag table
│   ├── GRAPHICS.md                  # Graphics pipeline documentation
│   └── archive/                     # Historical plans / task specs / PR bodies (not current)
└── README.md                        # Human-facing README
```
<!-- structure:end -->

---

## Architecture Deep Dive

### State Management: Provider Pattern

State is no longer owned solely by `App.tsx`. Three React Context providers (plus `AutoNightDriver`, which renders nothing) wrap the app via `src/app/AppProviders.tsx`:

> **Hot POV state is NOT in React.** `heading`, `pitch`, `zoom` and `carHeading` change on every mouse move / key repeat / cruise tick, so they live in the external store `src/state/povStore.ts` (`povStore.get()/setHeading()/…`). Writers (input handlers, tours, shared sessions) call the stable setters; per-frame readers (`WebGPUCanvas`, the car runtime bridge) read `povStore.get()` imperatively; components subscribe with `usePovSelector` / `useThrottledPov` (HUD readouts, ≤10 Hz) or push into imperative sinks with `usePovEffect`. Never add POV back to a context value — `src/app/AppShell.renders.test.tsx` fails if `AppShell` re-renders on POV writes. Provider values are memoized; keep them so.

1. **`StreetViewProvider`** (`src/hooks/useStreetView.tsx`)
   - Owns the `google.maps.StreetViewPanorama` ref, scraped canvas ref, position, and `isTransitioning` (heading/pitch/zoom are `povStore` writers re-exported as `setHeading`/`setPitch`/`setZoom`; the Maps `setPov` sync subscribes to the store and stays paused during hold).
   - `advance(direction, currentHeading?)` calls `findBestLink` and triggers `pano.setPano()`.
   - `teleport(lat, lng, targetHeading?, targetPitch?)` moves the panorama — shares the same `armHold()` hold-pause as `advance()` (see *Hold-Pause Transition* below).
   - `isTransitioning`/`isPanoramaReady` (hold-pause state) are set on advance/teleport and cleared once the new canvas passes the stability check in `src/services/maps/panoramaStability.ts` (not a fixed delay).
   - Maintains a `renderer` ref for GPU transition coordination.

2. **`ViewModeProvider`** (`src/hooks/useViewMode.tsx`)
   - Owns `viewMode: 'freelook' | 'car'`.
   - Exposes `setCarHeading` (the value lives in `povStore.carHeading`, independent of head-look heading).
   - Exposes `controlMode`: `FREE_LOOK` | `STEER` | `UI_INTERACT`, derived from the pure cabin input machine (`src/car/input/cabinInputMachine.ts`, transition table `CABIN_INPUT_TRANSITIONS`), fed through `dispatchCabinInput(event)`. The returned pointer-lock effect must be run by the caller inside the same event handler (`applyPointerLockEffect`).
   - Initializes / toggles the Three.js car mode via `initCarMode()` from `src/car/index.ts`.

3. **`EnvironmentSettingsProvider`** (`src/hooks/useEnvironmentSettings.tsx`)
   - Exposed as memoized slices — `useWeatherSettings()`, `useLightingSettings()`, `useGradeSettings()`, `useCarEnvSettings()` — so a consumer re-renders only when its slice changes; `useEnvironmentSettings()` is the aggregate (re-renders on any change, use it only in the shell).
   - Owns all weather and color-grading uniforms: `rainIntensity`, `snowIntensity`, `wind`, `vibrance`, `saturation`, `contrast`, `exposure`, `temperature`, `tint`, `timeOfDay`, `fogDensity`, `nightIntensity`, `headlightsOn`, `domeLightOn`, `highBeam`, `isRoofOpen`, `shaderEffectsEnabled`, etc.
   - Exposes `applyTimeOfDayPreset('day' | 'sunrise' | 'sunset' | 'night')` and `applyColorGradingPreset(string)`.
   - Computes `ambientLightColor` CSS string for dashboard glass tinting.
   - Consumed by `WebGPUCanvas.tsx` (slice hooks) and forwarded to `Renderer.updateWeatherParams()` every frame.
   - **Auto-night** (`autoNightMode`, on by default unless a `?look=` boot patch is present): `app/AutoNightDriver.tsx` mounts `hooks/useAutoNight.ts`, which drives `nightIntensity` and the sun/moon uniforms from the real clock at the panorama's position (`services/geo/autoNightModel.ts`, SunCalc). Picking a time-of-day preset or look turns it off; the weather panel's **Auto** button turns it back on.

### View Routing

```
App.tsx
├── AppProviders (src/app/AppProviders.tsx)
│   ├── StreetViewProvider
│   ├── ViewModeProvider
│   └── EnvironmentSettingsProvider
└── AppShell (src/app/AppShell.tsx)
    └── MainView
        ├── FreeLookView (when viewMode === 'freelook')
        └── CarModeView (when viewMode === 'car')
```

`MainView.tsx` simply reads `useViewMode().viewMode` and renders the appropriate view.

### Render Cycle: Canvas Scraping → WebGPU

1. **Google Maps API** loads in `StreetView.tsx` via dynamically injected `<script>` tag with `callback=initGoogleMaps`.
2. `MutationObserver` watches the panorama container, collects all `<canvas>` elements, sorts by pixel area, and selects the largest one ≥256×256 pixels.
3. The canvas ref flows: `StreetView.tsx` → `StreetViewProvider` (via `setCanvas`) → `AppShell.tsx` → `WebGPUCanvas.tsx` → `Renderer.ts`.
4. `Renderer.ts` uploads the canvas every frame with `device.queue.copyExternalImageToTexture`.
5. The dual-pass pipeline renders to screen.

**Important**: The hidden Google Maps DOM element must maintain `opacity: 1`. Google Maps stops updating its internal render canvas when opacity drops too low. The element is pushed behind the WebGPU canvas via `zIndex: 0` vs `zIndex: 1`.

### WebGPU Dual-Pass Pipeline (`src/renderer/Renderer.ts`)

`Renderer.ts` is a **façade** exposing `StreetViewRenderer`; the moving parts
live in named modules beside it. Add a boot step, a pass, or a frame stage to
the module that owns it, not to the façade:

| Module | Owns |
|---|---|
| `deviceInit.ts` | adapter request options, limit checks, canvas output (HDR/P3) policy, capability matrix |
| `bootDevice.ts` | the boot sequence and **the only main-thread `requestDevice` call site** (`deviceInit.test.ts` pins it; the scene-depth Worker's device is the one other, see *Scene depth*) |
| `streetViewPass.ts` | pass-1 pipeline + bind group layout, the panorama sampler, the pass-1 encode |
| `gpuPipelineFactory.ts` | validation-safe shader module / pipeline creation (`getCompilationInfo`, `create*PipelineAsync`, error scopes); the only place `createShaderModule` / `create*Pipeline` may be called (`gpuObjectLabels.test.ts`) |
| `framePasses/` | the ordered pass registry (`depth` (lazy) → `semantic` (lazy) → `atmosphere` (lazy, High/Ultra) → `streetview` → `historical-wipe` → `weather` \| `present-fallback` → `temporal` (lazy, `?temporal`) \| `upscale` (lazy, below scale 1) → `cabin-composite`): concurrent init, `ready \| failed` per pass on `webgpuProbe.passes`, only ready + enabled passes encoded; `FrameContext.aux` carries auxiliary inputs (scene depth); `FrameContext.renderScale` / `roadTarget` the frame's render scale |
| `renderScale.ts`, `frameBudget.ts`, `upscale/` | render scale (#329): the request (preset range or `?scale=`), the pure budget loop, the FSR 1.0 EASU + RCAS / bilinear upscale — see `docs/GRAPHICS.md` §7 |
| `temporal/` | the temporal resolve (#360, `?temporal`): motion field (`motion.wgsl`), history validity (`TemporalHistoryTracker`), Halton jitter applied in pass 1, `TemporalPass` (resolve + RCAS present, in `upscale`'s place), `webgpuProbe.temporal` — see `docs/GRAPHICS.md` §7 |
| `depth/` | scene depth (#320): the lazy `depth` pass, the depth Worker, the shared scene-depth bind group + zero fallback — see *Scene depth* |
| `atmosphere/` | the physically based atmosphere's LUTs (Hillaire 2020): the lazy `atmosphere` pass, rebuilt on change from the sun and the live visibility; C++ reference in `atmosphere_module.cpp` — see `docs/GRAPHICS.md` §10 |
| `semantic/` | semantic scene layer (#352): the lazy `semantic` pass riding the depth Worker, the class table, weather group 3 + zero fallback — see *Semantic scene layer* |
| `frameLoop.ts` | uniform packing, timestamp slots per pass id, and the per-frame encode (uniforms → registered passes → resolve → submit) |
| `deviceLossRecovery.ts` | capped (3), backed-off re-init after a genuine device loss; the renderer never reports a loss it caused |
| `textureLifecycle.ts` | `videoTexture` / intermediate texture create, resize, upload, bind group |
| `holdTransition.ts` | hold-pause state; the guard that keeps the live Maps canvas off the GPU while a pano reloads |

What stays on the class is what needs the instance: `init`/`dispose`/device
lost, the hold-pause guards, and the public renderer surface.

**Pass 1** — `streetview.wgsl`
- Source: Google Maps canvas → `copyExternalImageToTexture` → `rgba8unorm-srgb` GPU texture (stored in `videoTexture`).
- Vertex shader: fullscreen triangle-strip (no geometry buffer).
- Fragment shader: samples texture with zoom + pan uniforms `[time, zoom, panX, panY]`.
- Output target: `rgba16float` intermediate HDR texture (`intermediateTexture`).
- During panorama transitions, a transition pipeline (fade/zoom/zoom-blur/zoom-chromatic) is swapped in, blending `prevTexture` (snapshot of the departing panorama) with `videoTexture` (live incoming panorama).

**Pass 2** — `weather-post.wgsl`
- Source: HDR intermediate texture.
- Fragment shader: color grading chain (vibrance → saturation → contrast → temperature/tint → exposure), then procedural rain + snow composited additively, plus atmospheric effects (fog, light shafts, heat shimmer, lens flare, chromatic aberration, dust, humidity haze), nighttime mode, headlights, dome light, astronomical lighting (sun/moon), ACES tonemapping.
- Output target: swap-chain surface (screen).
- **Tonemap variant**: when `configureCanvasContext` actually applied `toneMapping: { mode: 'extended' }` (`?hdr=1` on a capable display), the renderer fetches the `hdr_grade` variant (`weather-post.hdr_grade.wgsl`), whose `aces_tonemap` (`src/shaders/weather/grade.wesl`, `@if(hdr_grade)`) evaluates the ACES shoulder against `EXTENDED_TONEMAP_HEADROOM` instead of assuming SDR white is the peak, so highlights survive into display headroom rather than clamping at 1.0. **No new uniform slot, the 44-float layout is untouched**; `linkedShaders.test.ts` proves the variant differs from the default in that one function. Default SDR boot compiles the default variant.
- **Dual-source variant**: with `dual-source-blending` enabled the renderer fetches `weather-post.dual_source*.wgsl`: `fs_main` also writes the precipitation to `@blend_src(1)` (`DUAL_SOURCE_PRECIP_BLEND`; over the cleared target it is the in-shader composite, pixel for pixel). Before #372 this variant was assembled with the pre-spec `@second_blend_source` spelling, which Tint rejects, so the pass failed to compile on every device that enabled the feature.
- **Source**: `src/shaders/weather-post.wesl` (entry points only) + the shared `src/shaders/weather/*.wesl` and `lib/*.wesl` modules, linked by `scripts/gen-shaders.mjs` into the committed `public/shaders/weather-post*.wgsl` (see **Shader sources (WESL)** below).

The intermediate HDR texture is lazily created and resized in `ensureIntermediateTexture()` when canvas dimensions change. Do not cache `GPUTextureView` across frames.

**Pass 2b (opt-in)** — `weather-post-compute.wgsl` via `ComputeWeatherPostProcessor.ts`, selected with `?weather=compute` or the `high` / `ultra` visual quality presets (Low and Medium stay fragment; a High preset that fails the compute limit gate degrades once to fragment and records it on `webgpuProbe.weatherDegrade`). Same effects as Pass 2, but as a `@workgroup_size(16,16,1)` compute shader writing an `rgba16float` storage texture (`COMPUTE_WEATHER_OUTPUT_FORMAT`; colour history matches it, particle state stays `rgba32float`), followed by a `textureLoad` blit render pass to the swap-chain surface. Its 13-entry bind group is built once per ping-pong parity and reused until a bound resource changes (resize, particle seeds, history) — never per frame. Uses an `extraBuffer` storage array (index 0–39) mapped to the same `WeatherParamIndex` layout as Pass 2, and exposes additional `image_video_effects`-compatible bindings for depth textures, data textures, and a `plasmaBuffer` storage array. Live resources: `writeDepthTexture` / `readDepthTexture` (bindings 6/4), `plasmaBuffer` (binding 12, the fBm dust tile from `renderer/weatherNoiseTile.ts`), and GPU precipitation on bindings 7/8 (`weather-particles.wgsl`, seeded by `renderer/weatherParticleSeeds.ts`) at High/Ultra. `dataTextureC` stays a 1x1 dummy. Every effect helper is the same WESL source as Pass 2's (`src/shaders/weather/`, read through `weather/bindings.wesl`'s `p_*()` accessors, which the `compute` condition points at `extraBuffer`); `src/renderer/weatherShaderStructure.test.ts` pins what each path must do (compute-only particle layer, colour history and temporal fog, weight-0 guards). See "Weather Post-Process: Fragment vs Compute" in `docs/RENDERER_FALLBACK.md`.

`ComputeWeatherPostProcessor.ts` is a **façade**; the moving parts live in `src/renderer/computeWeather/` — `constants.ts` (sizes, workgroup, blit shader), `resources.ts` (samplers, shared buffers, 1×1 dummies, write/depth/history textures), `particles.ts` (GPU precipitation: state ping-pong, density splat, the three pipelines), `lut.ts` (look-LUT swap, bind group 1), `weatherParams.ts` (the shared 44-float block), `pipeline.ts` (bind-group layouts + builders — **the binding indices**), `dispatch.ts` (pass recording and ordering). Add a new weather surface by extending the relevant module, not the façade.

**Note on coverage**: the shader tests read only WESL / linked WGSL and `weatherPostProcessor.contract.test.ts` only checks method names, so neither one covers the TypeScript. Runtime behaviour of the compute path — binding indices, ping-pong ordering, pass sequence, resource lifecycle — is pinned by `src/renderer/computeWeather/__tests__/computeWeather.characterization.test.ts` against the fake `GPUDevice` in `fakeGpu.ts` (jsdom has no `navigator.gpu`). Extend those when you add a binding or a pass.

### Runtime contexts (`src/runtime/contexts.ts`, #361)

The capability manifest — GPU (the road's request options, `adapter.info`,
features, limits), display (HDR / P3 media queries, measured refresh rate),
audio output, cross-origin isolation, storage estimate, battery / save-data —
as a frozen snapshot on `window.__SV__.contexts`. Every subsystem reads it; it
is the only module that queries `(dynamic-range: high)` / `(color-gamut: p3)`
or calls `navigator.getBattery` (`contexts.scan.test.ts`). `?hdr` / `?p3`
default to `auto`; display changes re-configure the canvas
(`Renderer.applyDisplayOutputChange`). There is one `AudioContext`
(`audio/audioRuntime.ts`) with named buses into a master limiter. Details:
`docs/RENDERER_FALLBACK.md` § Runtime contexts.

### Scene depth (`src/renderer/depth/`, #320)

A monocular depth map of the road frame (Depth Anything V2 Small through
onnxruntime-web's WebGPU EP) that fog, rain/snow, DOF and the hop-release dolly
read through `sceneDepth()` instead of the screen-Y proxy. Opt-in (weather
panel / `?depth=on`; ~25 MB once) and only weighted at High/Ultra (`depthBlend`
0.6 / 0.8). Full design: [`docs/SCENE_DEPTH.md`](docs/SCENE_DEPTH.md).

- **Input**: the pass-1 intermediate only, via `gpuChores.downsampleTexture` —
  never the Maps canvas or `videoTexture`, never while `holdActive` or a
  transition runs (`depthScheduler.ts`: settle 150 ms, ≤ 5 Hz, one in flight).
- **Runtime**: a module Worker (`depthWorker.ts`) imports ORT from a pinned
  jsDelivr URL — no npm dependency, nothing in the bundle (bundle guard test +
  `check-bundle-budget.sh`). It owns **its own `GPUDevice`** (a device cannot
  enter a Worker, and a model fault must not take the road down); that is the
  one `requestDevice` outside `bootDevice.ts`. `shader-f16` there selects the
  `q4f16` model, else `q4`. Its adapter follows the road's policy (#361): the
  `init` message carries the road's request options and adapter identity
  (`depthAdapterPolicy.ts`; one opposite-preference retry on a different GPU,
  then `adapterMismatch`), and a lost Worker device is recovered by
  `DepthController` with `deviceLossRecovery.ts`'s capped backoff — depth and
  the semantic session resume without a toggle (`state: 'recovering'`).
- **Model**: Apache-2.0 Small only (Base/Large are CC-BY-NC). Not in git —
  `npm run fetch:depth-model` puts the pinned, SHA-256-checked files into
  `public/models/depth/` (deploy runs it); the Worker caches the verified file
  in its own Cache API bucket. The SW never touches `/models/`.
- **Output**: normalised + calibrated to the proxy's scale (`depth = q / n`,
  `depthMath.ts`) → `r16float` → `FrameContext.aux.depth` → weather group 2,
  pass-1 group 1 (`sceneDepthBinding.ts`). Params (`SceneDepthParams`, 48 B) live
  in the pass's own uniform buffer — never weather slots.
- **Weight 0 is bit-exact**: no map / off / Low–Medium bind an all-zero block and
  every consumer takes its pre-depth branch. Keep those branches when editing
  `sceneDepth`, `rain`, `snow` or `samplePrevForRelease`.
- **Optional pass**: lazy, so absent from `webgpuProbe.passes` until switched on;
  a failure (model missing, integrity, device lost, no chores readback) is
  reported there and in `window.__SCENE_DEPTH__`, never on the road frame.

### Semantic scene layer (`src/renderer/semantic/`, #352)

A 7-class street segmentation (sky, road, sidewalk, building, vegetation,
vehicle, person; `semanticClasses.ts`) from a **second session in the depth
Worker** — DDRNet23-Slim (MIT), fed the same ImageNet tensor as depth, so one
readback and one upload serve both. Opt-in (`?semantic=on` / weather panel,
~12 MB once), needs scene depth on, weighted only at High/Ultra
(`semanticBlend` 0.8 / 1). Full design: [`docs/SCENE_SEMANTIC.md`](docs/SCENE_SEMANTIC.md).

- **Wiring**: `SemanticController` (lazy pass `semantic`) is a `SemanticSink` on
  `DepthController` — maps ride depth inferences (no own cadence), share its
  epoch/trust rules, decode to `rg8unorm` (class + 1, probability) →
  `FrameContext.aux.semantic` → weather **group 3** in both shaders
  (`sceneSemanticBinding.ts`, `SceneSemanticParams` 64 B, own uniform buffer).
  Its sky edge feeds `resolveHorizonFrame` (preferred over the row estimate).
- **Weight 0 is bit-exact**: every `semantic*` WGSL helper and `classWeight`
  returns its input first when `semParams.blend <= 0.0`; class ids are read with
  `textureLoad` only (never filtered). Helpers are written once
  (`src/shaders/weather/semantic.wesl`, `sky.wesl`) and linked into both
  weather paths (`sceneSemanticBinding.test.ts`); the windshield portal never reads
  the map (`windshieldPortal.parity.test.ts`).
- **Model**: not in git; `npm run fetch:models` downloads the pinned archive and
  **rebuilds** it deterministically (`scripts/lib/onnxSurgery.mjs`: no
  normalisation prologue, symbolic H/W, fp16-stored weights, the 7-class head)
  — both the archive and the result are SHA-pinned in
  `semanticModel.manifest.json`. Changing the surgery or the class table changes
  the SHA: re-pin and bump `cacheVersion`.
- **Lazy**: `Renderer` holds a `SemanticLayer` (pass stub + options); the
  controller is its own chunk, imported on first enable — keep value imports of
  `SemanticController` / `semanticParams` / `semanticHorizon` out of main-bundle modules.
- **Worker**: ORT on WebGPU is not re-entrant — every session create / run /
  release in `depthWorker.ts` goes through `onOrtQueue`.
- **Probe**: `window.__SCENE_SEMANTIC__` (`__SV__.sceneSemantic`) — state,
  inferences, `inferenceMs`, class `histogram`, `meanConfidence`, `skyEdgeY`.

### Split frame tail, stereo and the WebXR cockpit (`src/renderer/reproject/`, `src/xr/`, #331)

The road frame can end with a **tail**: a second submit that runs
`reproject.wgsl` and then the cabin composite (`framePasses` phase `tail` /
`last`). It exists only with `?latelatch`, `?stereo=sbs|anaglyph` or a WebXR
session presenting; otherwise the frame is exactly the pre-#331 frame.

- **Why a tail**: `WebGPUCanvas`'s rAF packs the road before the car loop's rAF
  derives this frame's POV (`cabinPovSync`) and renders the cabin. rAF
  callbacks of one display frame share a timestamp and present together, so
  the tail is **deferred until the car loop calls
  `frameTailScheduler.producerDone(frameTime)`** — road and cabin then show the
  same frame's POV. A tail the producer never releases is dropped (the canvas
  repeats, never black).
- **Late latch**: the tail turns the packed frame to the POV read *now* — an
  exact rotation (`reprojectMath.latchRotation`; the shader takes a 3×3
  `sourceFromOutput` plus the output's frustum). Delta 0 → mode `copy`
  (`textureLoad`, bit-exact). Probe: `__STREETVIEW_PROBE__.getLateLatch()`.
- **Stereo**: a gather warp along the row by depth (map blended with the
  proxy), nearest-far-neighbour disocclusion fill + 3-tap blur. 64 mm IPD,
  convergence 1 m on a flat display (the mono cabin sits at zero parallax),
  infinity in a headset (each eye has its own frustum). The cabin renders two
  eye cameras derived from the head camera (`car/interior/cabinStereo.ts`,
  request via `renderer/cabinStereoRequest.ts`) into one side-by-side target.
- **WebXR** (`xr/xrSession.ts`): `immersive-vr` + the WebXR/WebGPU binding on
  the **one** device (requested `xrCompatible` in `bootDevice.ts` when
  `xr/xrSupport.ts` finds a headset — reported as `capabilityMatrix.xrCompatible`).
  Entered from the HUD's **Enter VR** button (a user gesture). While presenting,
  `xr/frameClock.ts` runs the road and car loops from the session's rAF, so the
  tail draws each eye into the projection layer's sub-image *inside* the XR
  callback (`renderer/xrPresentFrame.ts`). The head pose goes to
  `cabinHeadStore` (clamped yaw/pitch) + `cabinHeadOffsetStore` (clamped lean,
  `carSpatialModel.HEAD_OFFSET_LIMIT`); roll and the rest ride in each eye's
  `eyeFromHead`. **The rig never moves.** The left stick steers via `XR_STICK`
  rows in `CABIN_INPUT_TRANSITIONS` (STEER for the whole session); the right
  trigger presses dash controls along its ray
  (`car/runtime/interaction.pressCarInteriorAlongRay`). The release dolly is
  capped in a headset (`depthParams.XR_RELEASE_DOLLY_SCALE`). Fallbacks:
  `docs/RENDERER_FALLBACK.md` § WebXR fallback matrix.

### Virtual frame clock — the film export's time base (`src/xr/frameClock.ts`, #374 slice 1)

The frame clock has a third source besides the window and an XR session: the
**virtual** clock. `beginVirtualFrames(startMs)` takes every queued loop off
the window; nothing animates until `stepFrame(dtMs)` / `stepFrameTo(timeMs)`
advances app time by exactly that and runs every queued callback once, in
request order. It wins over XR (a session that starts mid-export queues
behind it; `beginVirtualFrames` refuses while one presents). `endVirtualFrames()`
hands loops back with app time **continuous** — later real frames are offset
so no loop's `now − last` jumps or goes negative.

- **App time is `frameNow()`**: the virtual time while virtual, else
  `performance.now()` (+ that offset). Every per-frame consumer reads it —
  weather/shader time (`frameDriver`, `Renderer`, `WeatherPostProcessor`,
  compute `weatherParams`, the WebGL reference), auto-exposure / budget `dt`,
  depth/semantic `nowMs`, the camera-speed signal, the car loop's `dt` (vehicle
  sim, wipers, cabin particles and lights, limo atmosphere, mirror frost) and
  every crossfade/tween (hold release, `useTransition`, live conditions, trip
  heading ease, keyboard look). `frameClock.scan.test.ts` fails any module
  that imports the clock and reads `performance.now()` / `Date.now()`, except
  its short list of wall-clock measurements (the real-time recorder, readback
  ages, the Open-Meteo throttle, the stepper's own waits).
- **The render-scale budget is frozen while virtual** (as during a hold):
  an export's scale must not follow GPU timing.
- **Readiness** (`services/capture/virtualFrameStepper.ts`):
  `VirtualFrameStepper.step()` = wait for the inputs → `stepFrameTo(t₀ + n·1000/fps)`
  (computed, never accumulated) → `whenGpuIdle()`; the caller captures after.
  Inputs come from `Renderer.frameInputs()` (`types/frameInputs.ts`): the
  **hold** (waited out, never stepped — a hold that outlives `holdTimeoutMs`
  is an error, not a frozen film), **depth/semantic** work in flight
  (`DepthController` / `SemanticController.frameWork()`: model load, lazy
  chunk, inference — skipped and reported past `mapsTimeoutMs`), and the Maps
  **tiles** (two fresh `MapsCanvasSource` fingerprints that agree; reported
  `timeout` past `tilesTimeoutMs`). Waits run on the real clock; only steps
  move app time. Always `end()` in a `finally`.

### WebGL2 Fallback / Debug Renderer

`src/renderer/createStreetViewRenderer.ts` selects the post-processing backend. **WebGPU is required**: a failed boot probe is a hard-fail (blocking overlay). There is **no live GL weather class** in the runtime module graph — including for `?renderer=webgl` / stale localStorage (preference is recorded as `window.webgpuProbe.webglPreferenceDeferred`). Explicit flags:

```
?renderer=webgpu
?renderer=webgl   # still probes WebGPU only; GLSL is tests/docs only
?webgpu
?webgl            # same
```

Breadcrumbs: `window.rendererType`, `window.usingWebGPU`, `window.usingWebGL` (always false), `window.rendererFallbackReason`, and `window.webgpuProbe` (`ok`, `stage`, `reason`, `browserBrand` Chrome vs Edge, `adapter`, capability matrix). DevTools: with `?debug`, `window.__SV__.renderer.setBackend('webgpu' | 'auto')` (also `setWeatherMode`, `setEffectIsolation`, `setWireframe`); without `?debug` the handle is read-only. `setBackend('webgl')` reloads but does not start GL weather.

**Debug globals** (`src/app/svGlobals.ts`): each probe / debug global is typed by the module that publishes it (`declare global` next to the publisher), and `window.__SV__` reads them all — `probe`, `adapter`, `cabin`, `cabinAudio`, `gpuChores`, `gpuTimings`, `sceneDepth`, `streetView`, `renderer`, `placeSearch`, `rearViewFeed`, plus `frameSource` (Maps-canvas fingerprint stats), `perf` and `errors` (`debug/unhandledRejection.ts`, also on the backend chip). The old top-level names stay for one release. `debug/windowAccess.ts` is the only file under `src/` that casts `window` (`debug/windowAccess.test.ts` enforces it). The billing kill switches (`__PLACE_SEARCH__.kill`, `__REARVIEW_FEED__.kill`) are not gated on `?debug`.

SDR GLSL lives in `src/renderer/webgl/weatherReference.glsl.ts` for `webglLookParity.test.ts`. Live uniform lockstep is layout + pack + both WGSL processors. See `docs/RENDERER_FALLBACK.md`.

### GPU Transition System

`Renderer.beginTransition(mode)` (legacy path, `prevTexture` via GPU→GPU `copyTextureToTexture`) supports the named crossfade modes below, but the **active** mechanism for `advance()`/`teleport()` is the **hold-pause** system described next. Legacy transition shaders are now opt-in and load only with `?legacyTransitions=1`.

Supported legacy modes: `fade`, `zoom`, `zoom-blur`, `zoom-chromatic`.

### Hold-Pause Transition (cruise hops, autopilot/globe/search teleports)

`useStreetView.tsx`'s `armHold()` (shared by `advance()` and `teleport()`) does three things before changing the panorama:
1. `renderer.beginHoldTransition(heading, pitch)` — GPU-snapshots `videoTexture` into `previousFrameTexture`, records `capturePanX/Y`, sets `holdActive = true`.
2. A CPU-side `<canvas>` snapshot of the outgoing frame (`transitionSource`, diagnostics).
3. `setIsPanoramaReady(false)` + `setIsTransitioning(true)`.

While `holdActive`/`isPanoramaUpdatePaused` is true:
- `WebGPUCanvas.tsx` calls `renderer.renderHeldFrame(heading, pitch, zoom)` every frame instead of `renderStreetView(...)`. This **never uploads the live Google Maps canvas** — `streetview.wgsl`'s `holding` branch only samples `previousFrameTexture`, UV-shifted by the heading/pitch delta since capture (`samplePrevWithLookAround`), so mouse-look still pans the frozen frame and weather animation keeps running.
- `useStreetView.tsx`'s `pano_changed` listener polls the new (loading) hidden canvas with `getCanvasFingerprint()` until it reports `STABILITY_REQUIRED_STABLE_TICKS` consecutive identical fingerprints (and at least `STABILITY_MIN_DELAY_TICKS` have elapsed), then sets `isPanoramaReady = true`. A `STABILITY_MAX_TICKS` fallback prevents hanging forever on a status error or persistently-unstable canvas. **All of these constants live in `src/services/maps/panoramaStability.ts`** and are shared by this watcher, `StreetView.tsx`'s initial canvas-promotion poller, and `Renderer.ts`'s per-frame upload guard — change them in one place.
- Once ready, the release effect calls `renderer.endHoldTransition()` (clears `holdActive`) and runs a 250ms `requestAnimationFrame` crossfade via `setTransitionProgress(0→1)`.

**Regression guard**: `src/debug/streetViewProbe.ts` exposes `window.__STREETVIEW_PROBE__` with `getTimeline()` (armed/first-stable/released timestamps per hop) and `getWarnings()`. `Renderer.uploadLiveSource()` calls `streetViewProbe.warnLeak(...)` (a loud `console.warn`) if it's ever invoked while `holdActive` is true — i.e. if a future change bypasses the `renderStreetView()` hold guard. Call `window.__STREETVIEW_PROBE__.enablePixelWatch()` from DevTools to also flag abrupt brightness jumps in the visible canvas during a hold (opt-in; off by default). `scripts/hold-pause-probe.mjs` (`npm run probe:hold-pause`) drives this from Playwright against a running dev server.

### Navigation Algorithm (`findBestLink`)

`src/wasm/navigation.ts`:
1. Maps `direction` to a heading offset: forward=0°, right=90°, backward=180°, left=270°.
2. Iterates `panorama.getLinks()`, computes angular distance to target with wrap-around.
3. Returns the link within 45° of target, or `null` if none qualify.

Small math errors here cause users to walk backwards or loop in circles. Test changes manually in cruise mode.

### Routed Road Trips (`services/routing/`, `state/tripStore.ts`)

Pick a destination in **🧭 Trip** (`components/TripPlannerPanel.tsx`), and cruise drives there along real roads.

- **Route source**: `RouteProvider` (`route(req, signal)`, `billable`). Default is an OSRM-compatible endpoint from runtime `window.ROUTING_ENDPOINT` (unset → public OSRM demo, `''` → off). Every failure is a `RouteError` with a kind the planner explains — never a fake route. A Google Directions provider does not exist; the meter's `directions` cap is 0 (see `BILLING_SAFETY_CHECKLIST.md`).
- **Geometry**: `buildActiveRoute` keeps cumulative vertex distances, a 10 m resample (`polyline_resample`) and each step's along-track position (`polyline_project`). `projectOnRoute` searches a window around the last progress so out-and-back roads stay monotone.
- **Following**: `useCruiseMode` takes `routeGuide: getActiveRouteGuide`. Free look parks plain cruise but not a routed drive (`app/cruiseHops.ts`). With a trip in `driving`, each hop calls `RouteFollower.planHop(position, links)`: aim 12 m ahead along the route and take the link whose heading tracks it. **On-route hops pass no target hint, so they make zero extra Maps calls** — `useCruiseMode.route.test.tsx` asserts it; do not add a prefetch there. Cross-track > 40 m (or no link within 100° of the route) for 2 hops → one metered `getPanorama` re-snap 20 m ahead + `teleportToPanoSafe` (hold-pause path). Arrival (≤ 20 m) stops cruise and writes the summary. The car body eases toward the route after each hop (car mode only; snaps under reduced motion; head look follows only with rigid coupling).
- **State**: `tripStore` is an external store like `povStore` (progress changes per hop) — never put it in a provider value. Readers: the planner (`useTripSelector`), the globe (`globe/globeTripRoute.ts`), the cabin (`views/car/useCabinRouteGuidance.ts` → `setCarRouteGuidance` → `CenterDisplay`), the announcer (200 m / 50 m / arrival), `window.__STREETVIEW_PROBE__.getTrip()`.
- **Links & sessions**: `?route=lat,lng;…` (a `string` flag in `flags.ts`) plans on load; shared sessions carry the encoded stops (`SessionState.route`) and guests plan locally — the polyline never travels.
- **Trips you own** (#332, `docs/ROAD_TRIPS.md`): "Save for offline" walks the link graph along the route (`offline/tripPrefetch.ts`, metered `trip-prefetch`, cost confirmed first, stops at the cap). Offline (`navigator.onLine` false or `?offline=1`) the trip controller plans each hop with `graph_astar` over that graph (`routeGraphNavigation.planOfflineHop`, CSR via `wasm/graph.ts`); a greedy fallback is counted on `tripStore.offlineDrive`, never silent. Every drive is recorded (`trip/tripRecorder.ts`, IndexedDB `tripRecordings`); replay (`trip/tripReplay.ts`) is **one metered `getPanorama` by pano id per hop** (`replay`). `.svtrip` = gzip JSON via `CompressionStream`; `?trip=` only under 2 KB; `SessionState.replay` carries the link payload and guests replay locally. Metadata only — never imagery. Probe: `__STREETVIEW_PROBE__.getTripRecordings()`.
- **Session call meter** (`services/maps/callBudget.ts`): any new `getPanorama` call site must `tryConsume('panorama', '<source>')` first.
- **Live conditions** (`services/conditions/openMeteo.ts`, `app/LiveConditionsDriver.tsx`, `state/liveConditionsStore.ts`): opt-in Open-Meteo weather eased onto the weather controls over 1 s; one request / 10 min within 25 km; any slider move is a manual override until "Resume live". The dash shows the real weather at the pano in the centre screen's header whatever the effects are set to (`views/car/useCabinWeather.ts` → `setCarWeatherText`), and the ground elevation (`services/geo/elevation.ts` → `setCarElevation`); neither touches the weather controls.
- **Trip-aware radio** (`services/radio/tripRadio.ts`, `views/car/useCabinRadioBinding.ts`): after > 50 km, retune (fade-through) only on a country/state change and never a pinned station.

### Car Mode Rendering Stack

Car mode draws a Three.js cabin scene over the Street View output. The
**production default is `THREE.WebGPURenderer({ device })` on Street View's
shared `GPUDevice`**, and on that path it is **one canvas and one presented
frame** — the cabin renders into a `GPUTexture` that the Street View renderer
composites in its own command encoder. `?cabin=webgl` is the escape hatch back
to a second canvas stacked in CSS.

```
One-frame compositor (default WebGPU cabin)
├── React DashboardUI.tsx (DOM overlay)
└── WebGPU swap chain — a single canvas
    ├── Pass 3  cabin-composite.wgsl   (cabin texture over the road)
    ├── Pass 2  weather-post.wgsl      (grade + weather)
    └── Pass 1  streetview.wgsl        (panorama → HDR intermediate)
        └── Hidden Google Maps Panorama (DOM canvas, scraped)

?cabin=webgl (and every compositor fallback)
├── React DashboardUI.tsx (DOM overlay)
├── Three.js CarInterior.ts (second canvas, CSS-composited)
└── WebGPU swap chain (Pass 1 + Pass 2)
```

**One-frame compositor** (`renderer/cabinComposite.ts` +
`car/interior/cabinFrameTarget.ts`): `CabinFrameTarget` points the cabin
renderer at a `THREE.RenderTarget` with **`setOutputRenderTarget`** — not
`setRenderTarget`, which would drop three's `isOutputTarget` and silently
switch the cabin to linear working-space output — reads the backing
`GPUTexture` off `renderer.backend.get(...)` (a three internal, duck-typed and
null-guarded), and publishes it on the single-slot
`renderer/cabinOverlayRegistry.ts`. `Renderer` encodes `CabinCompositePass`
right after the weather pass on the same swap-chain view (`loadOp: 'load'`,
premultiplied source-over). three premultiplies in linear light and sRGB-encodes
afterwards, so `cabin-composite.wesl`'s `coverageEncoded` turns `encode(c·a)`
into `encode(c)·a` before blending over the already-encoded swap chain; without
it the 8 % windshield tint bleaches the daytime sky. Still one
`requestDevice`, still one `configureCanvasContext`, and with no cabin
registered the pass is not encoded at all, so free-look frames are unchanged.
Consequences worth knowing:

- **Cinema and snapshots are the presented frame.** `needsCabinOverlayLatch()`
  reads `renderer.isCabinCompositedInFrame()`; when it is false the 2D latch in
  `car/runtime/frameCapture.ts` is not wired up at all. The latch stays for
  `?cabin=webgl` and every fallback — do not delete it.
- **The road loop renders every frame.** The cabin has no canvas of its own
  to animate on, so a skipped road frame would freeze the wipers and gauges.
  There is no frame skipping at all since #329 — under load the road's render
  scale drops instead (`WebGPUCanvas.frameLoop.test.tsx`).
- **`cabinOverlayRegistry` must stay a single module instance.** It is written
  from the lazy car chunk and read from the eager renderer; a Rollup split that
  duplicated it would give each chunk its own state and break the handoff
  silently. `scripts/check-bundle-budget.sh` asserts it lives in exactly one
  chunk.
- **Every fallback is explicit** (WebGL cabin, no `setOutputRenderTarget`, a
  backend that will not expose the texture, a failed `cabin-composite.wgsl`
  load) and reported on `window.__CABIN_RENDERER_PROBE__.composited` /
  `.compositeReason`. See `docs/RENDERER_FALLBACK.md` § "When the compositor
  stands down".

**Windshield portal** (`WindowWeatherOverlay` → `WindshieldPortal`, `car/interior/cabinPortalMaterial.ts`): the WebGPU cabin's wet-glass layer when the shared device has `clip-distances`. The glass stays a hole onto the road frame; the portal draws **droplet lenses** that refract the road's **pass-1 HDR intermediate**, plus the decal's condensation mist, gated by a **persistent wet mask** the wipers wipe (`windshieldWetMask.ts`, stepped from `CarInteriorAnimator`'s wiper phase — the one writer). The mesh is trimmed to the glass aperture by `WorldPlaneClippingGroup`, which three emits as hardware clip distances. Without `clip-distances` (or on `?cabin=webgl`, `?portal=off`, before the first road frame, after device loss) the glass keeps today's hole + decal overlay — `WindowWeatherOverlay` always builds the decal and swaps it in that frame. Full design, the known look deltas, and the fallback matrix: `docs/RENDERER_FALLBACK.md` § "Windshield portal". Things to know before touching it:

- **The road → cabin handoff is `renderer/roadFrameRegistry.ts`**, a single-slot registry the eager `Renderer` publishes and the lazy car chunk reads (the reverse of `cabinOverlayRegistry`). It must stay a single module instance — `scripts/check-bundle-budget.sh` asserts it. It exposes the **intermediate only**: never the Maps canvas, never `videoTexture`, never the rear feed. `Renderer` retracts only its *own* source (a device-lost re-init can publish before the old teardown runs).
- **The portal samples ungraded HDR**, so `createRoadDisplay` mirrors the slice of `weather-post`'s `fs_main` that dominates the look (grade → night → vignette → rain darkening → ACES) from the packed weather values (`RoadLook`). Change one side and you must change the other: `windshieldPortal.parity.test.ts` (reads the shipped WGSL) and `e2e/windshield-portal.spec.ts` (real `weather-post` vs the mirror, on a GPU) both fail when they drift. If you add a stage to `fs_main` that shifts colour globally, mirror it or list it as a known delta.
- **Never dispose the road's texture through the cabin.** `roadFrameBinding.ts` wraps it in `THREE.ExternalTexture` behind `neuterDestroy` (three's `dispose()` would `destroy()` the road's live intermediate) and makes a *new* wrapper whenever the texture identity changes (three caches views by size), disposing the old one (safe *because* of `neuterDestroy`). The cabin re-reads the frame every frame before `render()`, and refuses a frame whose `device` is not the cabin's.
- **Derivatives before branches.** The TSL takes `dFdx`/`dFdy` for the glass→screen Jacobian in uniform control flow and reads every texture with an explicit level; a `textureSample` or derivative inside `If` is a WGSL validation error.
- **Output encoding.** The cabin target is `rgba8unorm-srgb` and three sRGB-encodes in its output pass, while the road writes ACES values to the swap chain unencoded; the portal therefore `sRGBTransferEOTF`s its lens colour so the encode lands on the road's own value. Read the cabin texture's raw bytes and you will see them double-encoded — decode before comparing.
- `?portal=off` forces the fallback on a capable device; `?no_clip_distances` leaves the feature out of `requestDevice` (`collectOptionalDeviceFeatures({ enableClipDistances: false })`), which is the honest way to test the no-`clip-distances` path.

- **`CarInterior.ts`** builds all geometry procedurally using `THREE.BoxGeometry`, `THREE.CylinderGeometry`, and custom `THREE.Shape` extrusions — no external GLTF/OBJ files.
- **`DashboardUI.tsx`** is a React overlay; its buttons call functions exported from `src/car/index.ts` directly (not through React state).
- **`RearviewMirror.ts`** renders the cabin rear-view glass. It never samples the forward Street View canvas (a forward *perspective* capture cannot be UV-shifted into a rear view). With a true rear sample bound via `setRearSample()` it shows that imagery, mirror-flipped and UV-registered against the car heading; with none it shows the honest "unavailable" glass. The glass (side mirrors and the visor's vanity mirror too) is an unlit shader the light rig cannot dim, so `setNightFactor()` drives it from `mirrorGlassLook()` in `cabinLightingRamps.ts`; its colours are linear in both the GLSL and TSL twins.
- **`rearViewFeed.ts`** is the only source of true rear imagery: a Street View **Static API** sample at `carHeading + 180`. The Static API is **billable per request**, so the feed is opt-in, throttled, deduped, session-budgeted, and killable — see `BILLING_SAFETY_CHECKLIST.md` § "Billable In-App Features" before changing any default. Driven by `useRearViewFeed`; toggled from the car dashboard's **Rear** button.
- **Vehicles**: `sedan` | `convertible` | `science-lab` | `limousine`. Configs live in `VehicleManager.ts`. Vehicle switching is managed by the `VehicleManager` singleton.
- **`car/interior/`** contains low-level builders: `GeometryFactory`, `MaterialFactory`, `LightingBuilder`, `LODManager`, `PostProcessingManager`, `DigitalClock`, `InteractionHelper`, `PerformanceProfiler`. Dash screens, vents, knobs and buttons take their coordinates from `centerStackLayout.ts` only; `centerStackLayout.test.ts` rejects overlaps and casts rays from each vehicle's driver eye to prove nothing covers a screen. Leather-covered parts use `leatherBox` / `leatherSleeve` (`leatherTrim.ts`), never a bare `BoxGeometry`: the UVs are in metres so the grain is one size everywhere, and seams are sewn as geometry (`stitchLeather`), not painted on the tile.
- **`car/ui/`** contains reusable dashboard primitives: `Button`, `IconButton`, `Slider`, `ToggleGroup`, `AudioVisualizer`, `ControlPanel`, `Icon`, and theme injection utilities.

**Cabin light has one sun and one sky** (`hooks/useCabinEnvironment.ts`, `views/car/CabinFeeds.tsx`, `car/interior/PanoEnvironment.ts`): the cabin sun is `useLightingSettings()`, the same one the road shader gets, whether Auto, a preset or a look set it. Never compute a second one from the clock. `cabinSunAltitude()` keeps the cabin no darker than the road when the night slider overrides a sun that is down. The pano IBL is a daylight photo, so `skyGrade()` (`cabinLightingRamps.ts`, pure) recolours it for golden hour, night and rain at constant luminance; `iblIntensityFromNight` alone owns its level. three has no environment tint, so the grade is painted into the 512x256 source (`panoSkyGrade.ts`) and refiltered into the *same* PMREM target, only past a visible step; a clear day hands over the photo untouched. The cabin is built asynchronously and anything sent before it exists is dropped: a feed either lives in `CabinFeeds` (mounted per `cabinEpoch`) or has `cabinEpoch` in its effect deps. The one exception is `setMirrorStreetViewCanvas`: the vanity mirror uploads the live Maps canvas without checking `holdActive`, so it must not be started for a late cabin until it does.

**The cabin sun is shadowed by formula** (`car/interior/sunAperture.ts`): no shadow map. The sun light's TSL `colorNode` follows the ray from each fragment to the sun and lets it through the windows, not the roof, doors, dash roll, seat backs or corner pillars; the shade keeps `SUN_SHADE_LEVEL`. `sunReachesCabin()` is the tested reference and `createSunThroughGlassNode` its twin: change both. Its openings are constants, so move them with the glasshouse. Its uniforms must stay in `renderGroup`. `?cabin=webgl` keeps the plain, unshadowed light.

**The skylight falls off from the same windows** (`car/interior/skyAperture.ts`): the pano IBL and sky fill know nothing about the car body, so `skyReachesCabin()` works out per fragment how much of the sky each surface sees past the glasshouse, from the windows down to the footwell. `createSkyThroughGlassNode` is its twin (change both). It hangs on the hemisphere light's `colorNode` and multiplies three's `ambientOcclusion`, so it reaches every lit material and touches indirect light only, never the sun, the lamps or emitters; do not move it to a material's `aoNode`, which would make every object re-upload each frame. At night the floor is spread more evenly (`bounceNight`) so the doors stay readable. `shadeFromSky()` is the `?cabin=webgl` stand-in and does nothing on WebGPU.

**Default cabin WebGPU** (`car/interior/createCabinRenderer.ts` — PR 2 of the #249 split, "one `GPUDevice`, one frame"): the single construction point for the cabin's Three.js renderer. On capable adapters (`webgpuProbe.ok` + Street View's shared `GPUDevice` from `Renderer.ts#getSharedGpuDevice`, requested in `renderer/bootDevice.ts` — still the only `requestDevice` call site) the default is `THREE.WebGPURenderer({ device })`. `?cabin=webgl` is the escape hatch back to a second WebGL overlay. Failed `WebGPURenderer.init()` falls back to WebGL; Street View weather stays up. The cabin never `configure()`s the panorama canvas. Custom GLSL (`ShaderMaterial`) is WebGL-only — TSL NodeMaterial twins live in `cabinTslMaterials.ts` and load with the further-lazy `three/webgpu` chunk (`preloadWebGPUCabinRenderer()`, awaited in `useCarDashboardBridge.ts` before `initCarMode()`). Isolation: `src/car/` must not contain `new THREE.ShaderMaterial` (GLSL factories stay in `src/shaders/`). The WebGPU cabin uses `NoToneMapping` so weather-post ACES is the only filmic pass; output color space follows `?p3` (HDR swap-chain stays on `configureCanvasContext`). `three/webgpu` stays its own chunk — see `scripts/check-bundle-budget.sh`. PMREM environment maps work on both backends through `car/interior/cabinPmrem.ts`: `THREE.PMREMGenerator` only drives a `WebGLRenderer`, but `three/webgpu` exports a separate `PMREMGenerator` with the same call shape, captured from the same lazy chunk as the renderer. Callers use its async `fromSceneAsync` for the studio-cube fallback because the WebGPU generator warns and defers when called before `renderer.init()` resolves — which is exactly when the lighting rig is built — so `LightingBuilder` re-checks that it still owns `scene.environment` before assigning, and drops its own target if `PanoEnvironment`'s pano IBL landed first. `optimizeTextures` and `applyPerformanceProfile` (`car/interior/performance.ts`) run on both backends: they take the `CabinRendererBackend` explicitly rather than sniffing the renderer, because neither `getMaxAnisotropy` nor `getContext` discriminates — `WebGLRenderer` carries a deprecated top-level `getMaxAnisotropy()` and the WebGPU `Renderer` has its own unrelated `getContext(): void`. Max anisotropy comes from `capabilities.getMaxAnisotropy()` on WebGL and `renderer.getMaxAnisotropy()` (a constant 16, no device access) on WebGPU; the compressed-texture extension probe stays WebGL-only. **`applyPerformanceProfile` is the only caller of `setPixelRatio`** (#260): `GPUPerformanceProfile.maxPixelRatio` is a *cap*, not a ratio, and `resolvePixelRatio()` clamps the live `window.devicePixelRatio` against it at apply time — `GPU_PROFILES` is a module-level constant, so a ratio captured there would freeze whatever display the tab loaded on. Do not add a second `setPixelRatio` call site. (The science-lab/limousine variants' own `WebGLRenderer`s are already gone — see **Variants are scene plugins** below. The windshield's road-sampling **portal** is the WebGPU cabin's wet-glass layer — see **Windshield portal** above.)

**`CarInteriorBuilder` orchestrates, it does not model.** The class holds no
geometry: it decides which sibling builders run, in what order, and merges
their handles into one `CarInteriorBuildResult`. The builders are
`CarInteriorDashboardBuilder` (dash, gauges, center display),
`CarInteriorSteeringBuilder` (wheel, column, wiper stalk),
`CarInteriorDoorBuilder` (door cards, console, instanced switch batch),
`CarInteriorSeatBuilder`, `CarInteriorShellBuilder` (floor, mats, roof, dome
light), `CarInteriorGlazingBuilder` (windshield, rear window, wipers),
`CarInteriorMirrorBuilder`, and `CarInteriorVariantBuilder` (per-vehicle
extras). Add cabin geometry to the builder that owns it, not to `buildAll()`.
The call order in `buildAll()` is load-bearing: `glowSprites` is consumed in
list order, so dashboard sprites come first, variant sprites next, and the dome
sprite last.

**Variants are scene plugins.** `ConvertibleMode`, `LimoAtmosphere` (`variants/limousine/LimoAtmospherePlugin.ts`) and `ScienceLabAtmosphere` (`variants/scienceLab/ScienceLabAtmosphere.ts`) each add only their vehicle-specific trim to the **shared** `interior.interiorGroup` and toggle `root.visible` from `setVehicleType()`. None of them owns a renderer, a canvas, or a camera — the driver seat, floor, roof and glass come from `CarInteriorBuilder` for every vehicle. They are constructed once in `car/runtime/lifecycle.ts` and updated from `updateCarMode()`. Because `rebuildCarInteriorForVehicle()` calls `interiorGroup.clear()` (detach, not dispose), everything living outside the builder — mirror planes and all three plugins — is re-parented through the `onCabinSocketsChanged` hook. `variants/__tests__/atmospherePlugins.test.ts` greps `src/car/variants/` for `new THREE.WebGLRenderer` and fails if one reappears: **do not add one.**

### Input Handling

**FreeLookInputHandler.tsx**:
- Mouse drag on target → pan heading/pitch.
- Scroll wheel → zoom.
- Right-click → advance forward.
- WASD / Arrow keys → advance in directions.
- `c` key → toggle car mode.
- Guards against input when `document.activeElement` is an input/textarea.

**CarInputHandler.tsx** (pointer lock; modes from `cabinInputMachine.ts`):
- `STEER` (locked, default on lock): mouse X → `carHeading` (rate-limited, `steerDeltaFromMouse`) + wheel; the head eases back to centre (`x·e^(−k·dt)`, in the bridge frame loop).
- `FREE_LOOK` (locked): hold RMB (`contextmenu` is prevented) or latch with `F` → mouse moves `cabinHeadStore` (`headYaw` +left, `headPitch` +up, radians, clamped ±90° / ±45°). Car untouched.
- `UI_INTERACT` (unlocked): cursor only; clicks raycast dashboard controls; a click on bare cabin requests the lock.
- `Tab` toggles UI_INTERACT ↔ previous locked mode. Esc is the browser's: `pointerlockchange` (lock lost) lands in UI_INTERACT. The first mouse delta after any lock change is dropped.
- `c` → recenter head, or toggle view mode if already centered. `q` / `e` → snap steer ±45° (not in FREE_LOOK). A/D steer, or turn the head in FREE_LOOK. W/S drive in every mode.

Both handlers attach **global `window` listeners** for `mousemove`, `mouseup`, `keydown`. Every UI overlay (panels, modals, inputs, dashboard buttons) **must** call `e.stopPropagation()` on mouse and keyboard events, or the panorama will spin when users type or click buttons.

### Accessibility System

`src/hooks/useKeyboardShortcuts.tsx` provides:
- `useKeyboardShortcuts(shortcuts, enabled)` — global key handler with modifier support.
- `useAnnouncer()` — ARIA live-region announcements for screen readers.
- `useFocusTrap(containerRef, isActive)` — traps Tab focus inside modals/panels.
- `SkipLink` — keyboard-only skip-to-main-content link.
- Accessibility settings persisted to `localStorage` under `webgpu_streetview_a11y_settings`.
- Body CSS classes toggled: `high-contrast`, `reduced-motion`, `large-text`, `keyboard-only-mode`.

### Performance & Adaptive Quality

The road's frame loop is `renderer/frameDriver.ts` (a plain class — `WebGPUCanvas.tsx` only mounts the canvas, boots the renderer and writes the driver's inputs; it has no rAF and does not re-render per frame). It implements:
- **Every frame renders** — never skip one to keep up (car-mode gauges and wipers animate on the road's frame).
- **Dynamic render scale (#329)**: the frame-budget loop (`renderer/frameBudget.ts`, fed GPU timestamps or the raw rAF interval) moves the road's render scale within the preset's range; `?scale=` pins it. Frozen through hold-pause and reduced motion. See `docs/GRAPHICS.md` §7.
- **Debounced resize**: 150ms debounce on window resize.
- **WebGPU device loss recovery**: reinitializes renderer on `device.lost`.

The driver's `FrameRateMeter` publishes FPS and frame time to `renderer/perfStore.ts` twice a second; `PerformanceStatsOverlay` subscribes to it. There is no adaptive preset downgrade — the render scale is the lever.

---

## Critical Danger Zones

### 1. Canvas Scraping (`src/components/StreetView.tsx`)
Google Maps does **not** expose a public canvas API. The implementation uses `MutationObserver` to watch the DOM, sorts `<canvas>` elements by area, and heuristically picks the largest one ≥256×256 pixels.

**Risk**: If Google changes their internal DOM structure, canvas detection silently breaks and the WebGPU output stays black. Do not add assumptions about canvas IDs, class names, or tree depth.

**Health model** (`src/debug/scraperHealth.ts`): StreetView emits a structured `ScraperHealth` snapshot (`locating` | `promoting` | `stable` | `lost` | `auth-blocked` | `timeout`) with canvas count, selected area, fingerprint age, and last error reason. AppShell / `buildMapsLoadingOverlay` surface **distinct** copy for scrape loss vs Maps auth failure vs WebGPU fallback. DevTools: `window.__STREETVIEW_PROBE__.getScraperHealth()`.

**Recovery**: The scraper does **not** stop after the first promote. MutationObserver + `pano_changed` + visibility/focus listeners + a steady 2s self-check re-query canvases if Google replaces the node mid-session. Never treat a single canvas element reference as permanent.

**Invariant**: Scraper container must keep `opacity: 1` (see `SCRAPER_CONTAINER_INVARIANTS`). Visibility is via `zIndex` / `pointerEvents` only — lowering opacity stops Google from painting.

### 2. Input Event Hijacking (`FreeLookInputHandler.tsx` / `CarInputHandler.tsx`)
Listeners are attached to `window`. Every UI overlay (panels, modals, inputs, dashboard buttons) **must** call `e.stopPropagation()` on mouse and keyboard events, or the panorama will spin when users type or click buttons.

### 3. WebGPU Texture Lifecycle (`Renderer.ts`)
- Adapter requests use an explicit power policy (`?gpu=low|high`, then battery heuristic, then high-performance default).
- `GPUCanvasContext.configure(...)` is explicit: `alphaMode: 'opaque'`, `colorSpace: 'srgb'`, `usage: RENDER_ATTACHMENT | COPY_SRC`.
- `ensureIntermediateTexture()` lazily creates/resizes the HDR texture.
- `videoTexture` is recreated when the scraped canvas changes dimensions.
- `copyExternalImageToTexture` is wrapped in try-catch to survive transient resize errors.
- Do not cache `GPUTextureView` across frames — the underlying texture may be recreated.
- Device loss teardown must unconfigure the canvas context before reinit (`WebGPUCanvas` handles fresh renderer creation via `reinitCounter`).

### 4. Hold-Pause / `isTransitioning` + `isPanoramaReady` Coordination
`StreetViewProvider` sets `isTransitioning = true` and `isPanoramaReady = false` when `advance()`/`teleport()` arm the hold (see *Hold-Pause Transition* above), and only flips `isPanoramaReady` back to `true` once the new hidden canvas passes the shared stability check — not a fixed delay. `WebGPUCanvas.tsx` reads `isPanoramaUpdatePaused` (`isTransitioning && !isPanoramaReady`) to render the frozen GPU snapshot (`renderHeldFrame`) instead of uploading the live (still-loading) canvas, and forces full fps during the hold/release. If this wiring breaks — the `holdActive` guard in `Renderer.renderStreetView()`/`uploadLiveSource()`, or the `isPanoramaUpdatePaused` check in `WebGPUCanvas.tsx` — cruise mode will flash blurry/low-res tiles on every hop. `window.__STREETVIEW_PROBE__` (`src/debug/streetViewProbe.ts`) is the regression guard for exactly this: it warns loudly if the live canvas is ever uploaded while a hold is active.

### 5. API Key Management & Referrer Restrictions (Root Cause of Issue #72)
The live demo at `test.1ink.us/streetview` historically showed "This page can't load Google Maps correctly" because the key baked into the bundle (or served via the committed `public/config.js`) had HTTP referrer restrictions that only allowed `go.1ink.us` (or localhost), not `test.1ink.us`.

**Current correct architecture** (as of the fixes for #72):
- **Primary (prod deploys)**: Runtime `window.MAPS_API_KEY` via `public/config.js` (injected by `deploy.py` when you pass `MAPS_API_KEY=...`).
- **Fallback**: `REACT_APP_MAPS_API_KEY` baked at build time.
- The committed `public/config.js` must **never** contain a real key (now empty + example file provided).
- Every `.env*` file except the `*.example` templates is gitignored (and `check-deploy-secrets.sh` / gitleaks fail if one is tracked); real dev keys only in `.env.local`.
- Every production key **must** list **all** demo hosts under HTTP referrers:
  ```
  https://test.1ink.us/*
  https://go.1ink.us/*
  ```
- The `gm_authFailure` global + `onMapsAuthFailure()` + React banners + DOM post-load scanner in `src/services/maps/loader.ts` give excellent visibility. The prebuild warning + deploy.py loud checks make the mistake obvious before it reaches users.

**Never** rely on a single baked key for multiple hosts with different restrictions. Always prefer the runtime override for the official demo. Do not commit new keys.

### 6. Shader Uniform Layouts
`weather-post.wgsl` (fragment pass, active by default) and `weather-post-compute.wgsl` (compute pass, opt-in via `?weather=compute` — see `docs/RENDERER_FALLBACK.md`) both expect the same 44-float (176-byte) parameter layout. The single source of truth is `src/renderer/weatherUniformLayout.ts` (`WeatherParamIndex`) — both `WeatherPostProcessor.ts` and `ComputeWeatherPostProcessor.ts` import it instead of hardcoding indices:
```
[0-5]   vibrance, saturation, contrast, exposure, temperature, tint
[6-10]  time, rainIntensity, snowIntensity, wind, speed
[11-15] nightIntensity, headlightsOn, highBeam, headlightHeading, headlightPitch
[16-17] domeLightOn, domeLightIntensity
[18-21] sunAzimuth, sunAltitude, moonAzimuth, moonAltitude
[22-31] fogIntensity, fogDensity, fogHeight, fogColorIndex, lightShaftsIntensity, heatShimmerIntensity, lensFlareIntensity, chromaticAberration, dustIntensity, humidityHaze
[32]    shaderEffectsEnabled
[33-34] cameraHeading, cameraPitch
[35]    wasmNoiseEnabled
[36]    sunrise
[37]    anamorphicStreak
[38-39] dofStrength, motionBlurStrength
[40-41] horizonEstimateY, horizonBlend (image-derived horizon, gpuChores/horizonEstimate.ts)
[42-43] padding
```

Scene depth is **not** in this block: it is its own bind group
(`depth/sceneDepthBinding.ts` — depth texture, sampler, 48-byte
`SceneDepthParams`) at group 2 in both weather pipelines and group 1 in pass 1.
The struct, its bindings and every reader are written once, in
`src/shaders/lib/sceneDepth.wesl` (the `scene_depth_group1` condition picks
group 1 for pass 1 / motion / reproject); `sceneDepthBinding.test.ts` checks it
against `SceneDepthParamIndex`.

The main `streetview.wgsl` uniform buffer is 12 floats (48 bytes,
`frameLoop.packFrameUniforms`, `PanoramaUniforms`):
```
[0-3]   time, zoom, panX, panY
[4]     transitionProgress (the release crossfade)
[5]     holdActive
[6-7]   capturePanX, capturePanY (pan at the hold snapshot)
[8-9]   jitter (temporal resolve sub-pixel offset, screen UV — 0 without `?temporal`)
[10-11] padding
```
The temporal resolve's own block is `temporal/temporalMath.ts`
(`TemporalUniformIndex`, 12 floats); `temporalMath.test.ts` checks it against
`temporal.wgsl`.

Changing either layout without updating `weatherUniformLayout.ts`, `Renderer.ts`, `WebGPUCanvas.tsx`, and `src/shaders/weather/bindings.wesl` (the fragment struct and the compute accessors — one file for both paths) will break rendering.

### 6b. Shader sources (WESL, #372)
Every WGSL file the renderer fetches is **linked**, not written: the sources are
`src/shaders/**/*.wesl` — one root per entry in `src/shaders/shaders.manifest.json`
(`streetview.wesl`, `weather-post.wesl`, …) plus shared modules imported with
`import package::…` — `lib/` (pass-agnostic: noise, scene depth) and `weather/`
(both weather paths: `bindings.wesl`, horizon, grade, precip, atmosphere, lens,
night, semantic, sky). `npm run gen:shaders` (`scripts/gen-shaders.mjs`, the
`wesl` linker — a pinned dev dependency) links each entry once per subset of
its `conditions` into `public/shaders/<entry>[.<condition>…].wgsl`, which is
committed so a shader change is a reviewable diff. Rules:

- **Edit the `.wesl`, never `public/shaders`.** `gen:shaders --check` runs in
  `npm run verify` and `prebuild`; the dev server (`weslRelinkPlugin` in
  `vite.config.ts`) relinks and reloads on every `.wesl` save.
- **A helper lives in one file.** Import it; never copy it
  (`linkedShaders.test.ts` fails on a second definition). Shared weather
  helpers read the weather block only through `p_<field>()`, the scene through
  `sampleScene()` (implicit derivatives in the fragment pass, level 0 in
  compute) and the noise tile through `wasmNoiseAt()` — `weather/bindings.wesl`
  resolves each to the right binding per path.
- **Variants are `@if` conditions** chosen by file name at pipeline-create time
  (`linkedShaderFile` / `weatherPostShaderFile` / `computeWeatherShaderFile` in
  `shaderFeatureVariants.ts`): `dual_source` and `hdr_grade` (fragment
  weather), `hdr_grade` (compute weather), `subgroups` (gpu-chores histogram).
  Fixed conditions select per-entry bindings: `compute`, `weather_particles`,
  `scene_depth_group1`. Nothing is assembled or linked at runtime, and `wesl`
  never ships (`scripts/chunks.json` → `everywhere.forbidden`).
- **Spell attributes the WGSL-spec way.** The linker drops attributes it does
  not know without a word; `gen-shaders.mjs` fails if one used in a source is
  missing from every output. It also tree-shakes declarations nothing
  references (e.g. the never-sampled `semanticSampler`) — fine with explicit
  layouts, and auto layouts never held unused bindings anyway.
- **Every linked variant is naga-validated** (`validate-shaders.mjs`,
  `linkedShaders.test.ts`), except the ones in `NAGA_KNOWN_GAPS` (naga, not the
  spec, refuses `subgroup_invocation_id` with a 2-D workgroup); the service
  worker precaches all of them (`listShaderUrls`).

### 7. Google Maps Canvas Opacity Requirement
The hidden Street View container must maintain `opacity: 1`. Google Maps stops updating its internal render canvas when opacity is low. Visibility is controlled via `zIndex` and `pointerEvents`, never `opacity`.

### 8. Road HDR handoff and `ExternalTexture` ownership (`roadFrameRegistry.ts`, `roadFrameBinding.ts`)
The windshield portal reads the road renderer's HDR intermediate through `THREE.ExternalTexture`. The road renderer owns that texture and replaces it on resize. Never let the cabin destroy it (`neuterDestroy`), never cache it across frames, never widen `RoadHdrFrame` to include `videoTexture` or the Maps canvas (the hold-pause guarantee — the portal sees only the frozen frame during a hop — rests on the frame carrying the intermediate and nothing else), and keep `roadFrameRegistry` a single module instance. See **Windshield portal** under *Car Mode Rendering Stack*.

---

## Testing Strategy

The project uses Vitest + React Testing Library plus a side-by-side Playwright E2E suite:

- **Framework (unit)**: Vitest + React Testing Library + jest-dom (`jest` is aliased to `vi` in `setupTests.ts` for CRA-era suites; prefer `vi.mock` for new mocks)
- **Run unit**: `npm test` (CI) or `npm run test:watch`
- **Setup file**: `src/setupTests.ts` — imports `@testing-library/jest-dom/vitest` and polyfills `TextDecoder`/`TextEncoder` from Node's `util` module onto `globalThis`. jsdom does not implement either; the polyfill protects suites whose transitive deps expect them at module-load time.
- **Framework (E2E)**: Playwright (`@playwright/test`, aligned with the `playwright` driver used by `scripts/hold-pause-probe.mjs`)
- **Config**: `playwright.config.ts` + specs under `e2e/`
- **Run E2E**:
  - `npm run test:e2e:smoke` — keyless UI shell (PR CI); skips `@keyed` tests
  - `npm run test:e2e:keyed` / `npm run test:e2e` — full suite; Maps-dependent cases need `REACT_APP_MAPS_API_KEY`
  - Optional: start `npm start` yourself and set `E2E_SKIP_WEBSERVER=1`
  - `npm run test:e2e:prod` — the **production bundle** (`vite preview` of `build/`) or, with `--live <url> --expect-sha <sha>`, a deployed site, under a console / network gate (#384, `e2e/prod/`, `docs/PRODUCTION_SMOKE.md`). PR lane: `ci.yml` `e2e-prod` (keyless); nightly: `production-smoke` (keyed); `deploy.yml` ends with the live run.
- **Artifacts**: traces / screenshots / video under `test-results/` and `playwright-report/` (gitignored); CI uploads them on failure

### Unit tests (Vitest/jsdom) vs. browser E2E (Playwright)
- **Vitest covers**: pure logic and math (`navigation.ts`, `panoramaStability.ts`, `scraperHealth.ts`, `app/mapsKeyUtils.ts`, `app/mapsLoadingOverlay.ts`, `app/sharedSessionSync.ts`, `app/historicalExperience.ts`), hook state machines (`useDeviceDetection`, `useTouchControls`, `useStreetView` hold-arming), backend hard-fail selection (`RendererBackend.test.ts`, `createStreetViewRenderer*.test.ts`, `webgpuBootProbe.test.ts`), and component smoke tests with `StreetView`/`WebGPUCanvas` mocked out (`App.test.tsx`). These run in jsdom with no real GPU — `navigator.gpu` is undefined, so `createStreetViewRenderer.test.ts` exercises the WebGPU hard-fail path (no WebGL construct); the `console.warn` noise (`WebGPU not supported...`) is expected test output, not a failure.
- **Playwright E2E covers**: real Chromium against `npm start` (or a static `build/` server): welcome boot, missing-key banner, bookmark panel input isolation, car-mode toolbar toggle, offline `service-worker.js` registration, `?renderer=webgl` → `window.rendererType` (when a Maps canvas exists), and keyed hold-pause hops via `window.__STREETVIEW_PROBE__`. Specs live in `e2e/*.spec.ts`.
- **Production smoke (`e2e/prod/`)**: boots the *built* app and fails on any `console.error`, uncaught error, failed request or same-origin 4xx/5xx (`gate.ts`; allowlist `gateAllowlist.ts` stays empty unless a third-party source is proven and reviewed). New prod specs import `test` from `./fixtures` and open pages with relative URLs (`openApp(page, '?flag')`) so a sub-path host works.
- **Legacy probe**: `npm run probe:hold-pause` remains for deeper intra-hold pixel checks; nightly runs both the keyed Playwright suite and this probe.

### WASM numeric layer (`cpp/` + `src/wasm/`)

The hot CPU math (noise tiles, fBm, particle seeds, batch geodesy, the cabin
audio engine, panorama luma analysis, scene-depth calibration) has **one
implementation**: the C++ in `cpp/src/*_module.cpp` (one translation unit per
domain: noise, geodesy, audio, hrtf, luma, cabin dsp, depth, link graph,
atmosphere, vehicle), shipped
as two committed SIMD128 binaries: `public/wasm/streetview-wasm.simd.wasm`
(every kernel, main thread) and `streetview-dsp.simd.wasm` (the cabin engine
alone, fixed memory, the AudioWorklet). The scalar build is CI's oracle and
never ships; the browser floor is Chrome 91 / Firefox 89 / Safari 16.4. There
is **no JS twin**: the binaries run on the main thread, in the AudioWorklet and
in Vitest (`src/setupTests.ts` instantiates the committed `.wasm` and installs
it — never mock it).

- **The ABI** is `cpp/include/streetview/abi.h`: one `SV_EXPORT(name)`
  declaration per export (`platform.h` — no `#ifdef __EMSCRIPTEN__` elsewhere).
  `npm run gen:wasm-abi` writes `src/wasm/abi.generated.ts`; `npm run
  check:wasm-abi` (in `verify`) fails a stale table or a binary whose wasm type
  section differs from abi.h; the loader binds through `bindWasmExports`
  (presence + arity). Never hand-edit the generated file.

- **Boot**: `src/index.tsx` awaits `loadBootWasm()` (`renderer/bootWasm.ts`)
  before rendering `<App />`, and `Renderer.init` awaits the same load beside
  its pass inits. A failure is `webgpuProbe = { ok: false, stage: 'wasm' }`
  plus the blocking WebGPU-failure overlay (`app/WasmBootFailure.tsx`,
  `e2e/wasm-boot.spec.ts`). `loadWasmModule()` rejects (and retries on the next
  call); kernel call sites use `requireWasm()`, which throws before the load.

Everything is pinned to **one set of golden vectors** captured from the
shipping binary by `scripts/gen-wasm-goldens.mjs`:

- **`npm run test:cpp`** — CMake host target + doctest goldens, built with
  `-Wall -Wextra -Wpedantic -Wshadow -Wconversion -Wdouble-promotion -Werror`
  under g++, clang++ and clang++ `-march=x86-64-v3`. Needs only `cmake` and a
  C++20 compiler. Everything (emcc too) builds with `-ffp-contract=off`: the
  goldens are bit-exact, and an FMA-contracting compiler would break them.
  `npm run test:cpp:asan` adds ASan + UBSan. Configuring writes
  `cpp/build-host/compile_commands.json`. Only `build-host` copies that file
  to `cpp/compile_commands.json` (ASan must not clobber it). `cpp/.clangd`
  points at `build-host`. `npm run lint:cpp` checks `cpp/.clang-format`
  (`npm run format:cpp` fixes) and runs clang-tidy, **gating on `bugprone-*`,
  `clang-analyzer-*` and `performance-*`** (`cpp/.clang-tidy`
  `WarningsAsErrors`; `cppcoreguidelines-pro-bounds-*` and modernize stay
  advisory), over `SOURCES` in `scripts/lint-cpp.sh`, which must list every
  `cpp/src/*.cpp`; CI `wasm-cpp-host` runs it after the g++ host build. A new
  translation unit also goes in CMake's `STREETVIEW_SOURCES` and
  `WASM_SOURCE_FILES` — `compileCommandsContract.test.ts` checks them.
  Every host build runs the suite twice: plain, and on the SIMD source path
  through SIMDe (`streetview_simd_tests`). `npm run test:wasm:sanitizers`
  runs it as `-msimd128` wasm under ASan/UBSan (CI `wasm-sanitizers`);
  `npm run fuzz:cpp` runs the libFuzzer harnesses in `cpp/fuzz/` (nightly).
- **`src/wasm/__tests__/wasmGoldenParity.test.ts`** — every golden, exactly,
  on the committed main binary through the TS loader (runs with `npm test`),
  including the `dsp_render` parameter scripts (FNV-1a checksums + excerpts),
  `luma_analyze` and the depth kernels. `cabinWorklet.test.ts` drives the real
  worklet source on the DSP binary with the cabin goldens.
- **Builds** go to `cpp/build-emscripten/out/`; `npm run build:wasm:update`
  copies the shipped binaries into `public/wasm/` (plain `build:wasm` and
  `npm run build` only compare, so a build leaves git clean).
- **Build flags** (`cpp/CMakeLists.txt`): `-sSTRICT=1`, `-flto` (Release), the
  pinned feature set `-msimd128 -mbulk-memory -mnontrapping-fptoint -msign-ext
  -mmutable-globals` (never relaxed-simd); the DSP binary is 1 MiB fixed, no
  growth, emmalloc (`check-wasm-abi`: no `memory.grow`, no imports, < 32 KB);
  `-s MAXIMUM_MEMORY` 128 MiB (sized when a 5K snapshot thumb reserved 64 MiB of
  arena; since #341 the thumb is canvas-prescaled to ≤ 640×360 first), `-s STACK_SIZE=65536` — `WASM_STACK_SIZE` in `src/wasm/marshal.ts`
  must match (the loader asserts it; `wasmAbiLock.test.ts` diffs it). A flag
  change that moves a single golden bit is dropped, not re-baselined.
- **`src/wasm/__tests__/wasmAbiLock.test.ts`** — abi.h vs the generated table
  vs both committed binaries' type sections, by signature (it narrows a param
  in a scratch abi.h to prove the chain fails).
- **`src/wasm/__tests__/wasmScratchArena.test.ts`** — the loader's real
  marshalling wrappers over the committed binary. Kernel buffers live in a
  `malloc`'d arena above the C++ stack (`src/wasm/marshal.ts`); **never** hand a
  kernel a fixed linear-memory offset — the old 64 KiB one overlapped the
  stack and corrupted `batch_haversine` at |lat| > 45°. The arena shrinks back
  to 64 KiB after an idle second (#341); the test asserts that and a ≤ 1 MiB
  high-water mark for a normal frame's kernels.
- **CI**: `wasm-cpp-host` (host builds + sanitizers + golden reproducibility),
  `build-wasm-emscripten` (C++ → the binaries via pinned emcc; the committed
  ones must match; ABI check; the scalar oracle against the goldens) and
  `wasm-sanitizers`. All are required. Every CI job runs on a pinned image
  (`ubuntu-24.04`) and `wasm-cpp-host` installs a named clang
  (`clang-18`/`clang-tidy-18`/`clang-format-18`, passed to
  `scripts/lint-cpp.sh` as `CLANG_FORMAT`/`CLANG_TIDY`): moving either pin is
  a deliberate PR (a clang-format bump is a reformat). The weekly
  `toolchain-canary.yml` builds on floating `ubuntu-latest` and opens a
  `toolchain` issue when the next image breaks, never a red `main`.
- **Cabin audio engine** (`cabin_dsp_module.cpp`, #321): runs inside the
  AudioWorklet (`src/car/audio/cabinWorkletSource.ts`) from
  `streetview-dsp.simd.wasm`; its convolver is UPOLS (128-sample partitions,
  in-house radix-4 FFT, up to 16384 taps — `docs/WASM_BRIDGE.md` §3a). Never
  reintroduce a main-thread PCM queue; post the binary's **bytes**, not a
  `WebAssembly.Module` (Chromium drops it with `messageerror`). Targets go
  through the `SharedArrayBuffer` seqlock (`cabinParamRing.ts`) when
  cross-origin isolated, else `params` messages. The car radio
  shares `src/audio/carAudioGraph.ts`'s context so it can run through the
  cabin. Probe: `window.__CABIN_AUDIO_PROBE__`; e2e: `e2e/cabin-audio.spec.ts`.
- **Vehicle model** (`vehicle_module.cpp`, `veh_*`; `docs/VEHICLE.md`): the
  car's physics — engine torque table, torque converter + lockup, automatic
  gearbox (shift map, edge-triggered kickdown), brakes, and pitch/heave/roll
  springs over a distance-keyed road profile — at a fixed 120 Hz step whose
  accumulator `src/car/vehicle/vehicleSim.ts` owns. The hop/cruise layer
  supplies only a *target speed*; the model's driver makes the pedals. It
  replaced `VehicleDynamics.ts`: never add a TS speed/rpm model back
  (`vehicleModel.scan.test.ts`). Telemetry is per-frame data in
  `vehicleTelemetryStore` (never context); the cabin engine's `load` is the
  model's. Probe: `window.__VEHICLE__` (`__SV__.vehicle`: speedKmh, rpm, gear,
  load, gearIndex, throttle, brake, accelMps2, latAccelMps2, pitchRad, heaveM,
  rollRad, shifting, shiftCount, lockup, redlineRpm). The parameter sheets
  (0–100 / 100–0 per variant) are held within 5 % by
  `vehicleSim.wasm.test.ts`.

**Language rule**: hot numeric / batch CPU work goes in **C++ → WASM only**. Do
not hand-write `.wat` algorithms and do not add new `src/**/*.js`
application code, and never re-implement a kernel in TypeScript (not even for
tests — Vitest runs the binary). Geodesy in particular has exactly one copy per formula:
`initialBearing` (`navigation.ts`) and `offsetLatLng`
(`historicalImagery.ts`) are thin dispatches onto the WASM exports, and route
geometry (`services/routing/routeGeometry.ts`) wraps `polyline_resample` /
`polyline_project`. One-line maths is the exception (#341): `normalizeAngle`,
`signedAngleDiff` and a single-pair `haversineMeters` are f64 TypeScript in
`navigation.ts` — boot-time UI never calls `requireWasm` for them, and the
batch kernels stay WASM. Full detail: `docs/WASM_BRIDGE.md`.
- **Rule of thumb**: if a behavior can be expressed as pure functions or mocked-component state transitions, write a Vitest unit test. If it requires a real browser, Maps canvas, or visual crossfade timing, put it in `e2e/` (or the hold-pause probe) — don't try to fake a GPU in jsdom.

### Existing Tests
- `src/wasm/navigation.test.ts` — Unit tests for `findBestLink`, angle math (`normalizeAngle`, `signedAngleDiff`, `absoluteAngleDiff`), and `haversineDistance`.
- `src/hooks/__tests__/mobile.test.tsx` — Mobile hook behavior tests (`useTouchControls` gesture state, `useDeviceDetection` quality settings, battery save mode).
- `src/App.test.tsx` — CRA-era smoke test, retained (renders without crashing, welcome modal visible).
- `src/services/maps/panoramaStability.test.ts` — Shared stability constants (tick/ms derivation) and `getCanvasFingerprint` (size floor, near-black rejection, dark-but-valid frames, change detection).
- `src/debug/scraperHealth.test.ts` — Pure scraper health reducer transitions (`locating`→`promoting`→`stable`→`lost`, auth-blocked, timeout) and `SCRAPER_CONTAINER_INVARIANTS` opacity contract.
- `src/debug/streetViewProbe.test.ts` — Hold timeline recording (armed/first-stable/released, render scale at arm and release), warning capping, opt-in intra-hold pixel-drift heuristic, and `getScraperHealth()` probe surface.
- `src/components/WebGPUCanvas.frameLoop.test.tsx` — the real render loop renders every animation frame (live, weather-only, held) at any frame time; GPU load lowers the requested render scale; a hold freezes it.
- `src/renderer/temporal/temporalMath.test.ts`, `TemporalPass.test.ts`, `Renderer.temporal.test.ts` — the temporal resolve (#360): jitter sequence and uniform layout (against `temporal.wgsl`); motion → resolve → present encode, ping-pong, history refused on the first frame / reset / resize; and the real `Renderer` — off builds nothing and leaves pass 1's jitter zero, `auto` / `on` present through the lazy pass, a hold / release / wipe reset history in their own frame, a failed resolve leaves FSR 1 presenting. `e2e/temporal.spec.ts` (`gpu`) runs the WGSL: a pan at 0.6 converges under 2/255 of native in 8 frames, beats FSR 1, and a hop resets with no ghost.
- `src/renderer/renderScale.test.ts`, `frameBudget.test.ts`, `upscale/UpscalePass.test.ts`, `Renderer.renderScale.test.ts` — render scale (#329): quantisation and the request/probe store; the budget loop on simulated timing traces (converges within 2 s, never oscillates by more than a step, backs off failed probes, learns a 50 Hz refresh, frozen holds); the EASU → RCAS / bilinear encode; and the real `Renderer` at scale 1 (no upscale built or encoded) vs 0.5 (scaled intermediate + road target), hold freeze, and a failing upscale.
- `src/hooks/__tests__/useStreetView.holdLook.test.tsx` — `advance()`/`teleport()` hold-arming, `setPov` suppression during hold, and teleport's no-op-while-transitioning guard.
- `src/renderer/RendererBackend.test.ts`, `src/renderer/createStreetViewRenderer*.test.ts`, `src/renderer/webgpuBootProbe.test.ts` — Backend preference/debug-flag parsing, WebGPU-required hard-fail (no WebGL construct), and `webgpuProbe` brand/stage records.
- `src/app/sharedSessionSync.test.ts` — Pure host broadcast payload builder + guest teleport dedupe policy.
- `src/app/historicalExperience.test.ts` — Historical comparison after-label derivation.
- `src/car/__tests__/rearViewFeed.test.ts` — Static-API URL/cache-key builders and the cost-control policy: throttle, dedupe, blockers, session budget, failure circuit breaker, kill switch.
- `src/car/__tests__/RearviewMirror.test.ts` — Honest-unavailable fallback plus the true-rear path (bind/clear, UV pan registration, coverage fade, head-pitch independence).
- `src/renderer/gpuChores/*.test.ts` — BT.709 hist/reduce/downsample goldens, `?no_gpu_compute` policy, single-device isolation from weather compute.
- `src/renderer/roadFrameRegistry.test.ts`, `src/renderer/Renderer.roadFrame.test.ts` — the road → cabin HDR handoff: what a `RoadHdrFrame` may contain (intermediate only), compare-and-clear retraction, and the real `Renderer`'s publish / resize / hold / look-capture / teardown wiring (GPU collaborators mocked; `TextureLifecycle` and the hold controller are real).
- `src/car/interior/windshieldWetMask.test.ts`, `windshieldWiperGeometry.test.ts`, `windshieldAperture.test.ts`, `roadFrameBinding.test.ts`, `windshieldPortalSupport.test.ts` — the portal's wet mask (persistence, phase-driven, real-time regrowth), wiper constants pinned to the decal GLSL, aperture planes + the world-space clipping group, the destroy-proof `ExternalTexture` binding, and the strict portal gate.
- `src/renderer/linkedShaders.test.ts` — the WESL tree (#372): no helper defined in two sources, `public/shaders` is the current link of `src/shaders` (no stale or orphan file), every linked variant naga-valid, and each variant (`hdr_grade`, `dual_source`, `subgroups`) differs from the default only in the functions its condition owns. `weatherShaderStructure.test.ts` keeps the weather paths' invariants (weight-0 depth / horizon guards, compute-only layers); `shaderFeatureVariants.test.ts` the variant file names.
- `src/car/interior/windshieldPortal.parity.test.ts` — drift tripwire: reads the shipped `weather-post.wgsl` and fails, by name, when a constant or the stage order the portal's display mirror assumes changes.
- `src/car/interior/WindowWeatherOverlay.test.ts` — portal vs decal selection, the per-frame swap back to the decal when the road frame goes away, wiper phase as the single driver, texture ownership on dispose, and the probe.
- `e2e/*.spec.ts` — Playwright smoke + keyed critical paths (see above).
- `e2e/windshield-portal.spec.ts` (+ `e2e/fixtures/windshield-portal/`) — the portal on a **real WebGPU device** (Chromium's SwiftShader adapter, which exposes `clip-distances`): real `weather-post` vs the display mirror, hardware clip distances present in the generated WGSL, wipers clearing droplets, the no-`clip-distances` and `?portal=off` fallbacks, a same-size road-texture replacement, both HDR formats, and the road's texture surviving the cabin.
- `e2e/scene-depth.spec.ts` (+ `e2e/fixtures/scene-depth/`, a CC0 photo) — scene depth with the real model on the production renderer: ready with no validation errors, depth weight 0 bit-exact with no depth, fog/rain/DOF/dolly changing the frame the way they should, the model served from the Cache API on the next visit, and a bad model failing the pass but not the frame. Needs `npm run fetch:depth-model`; ~220 s per inference on SwiftShader — nightly `gpu-models` lane only.
- `e2e/scene-semantic.spec.ts` (same fixture) — the semantic layer (#352) with the rebuilt model through ORT-web on SwiftShader: maps with a plausible class histogram, semantic weight 0 bit-exact across looks, no rain streaks over the sky, no wet or snow change on the walls, class-conditional night relight, sky replacement inside the sky only, and a missing model failing the `semantic` pass but not depth or the frame. Needs `npm run fetch:models`.
- `e2e/gpu-foundation.spec.ts` (+ `e2e/fixtures/gpu-foundation/`) — the production `Renderer` on the same device: a broken `cabin-composite.wgsl` / `weather-post.wgsl` is disabled and reported on `webgpuProbe.passes` with compilation info while the road frame still presents (pixel-checked) with no uncaptured errors; a broken `streetview.wgsl` fails boot at stage `pipeline`; DPR 2 gives a 2× backing store; an external `device.destroy()` re-inits exactly once and the renderer's own `destroy()` never does; render scale — `?scale=1` builds no upscale and presents the unflagged frame, `?scale=0.5` (FSR and `?upscale=bilinear`) presents a half-size road frame at full size, and a broken `upscale.wgsl` keeps the road at scale 1; temporal (#360) — `?temporal=auto` at 0.6 and `on` at 1 present through the resolve with history, a broken `temporal.wgsl` leaves FSR 1 presenting, and a hold, its release and a wipe each report no history in their own frame.
- The GPU specs run only in the **`gpu`** and **`gpu-models`** Playwright projects (SwiftShader launch flags in `playwright.config.ts`; `--use-vulkan=swiftshader` is what lets a frame *present* to a canvas without losing the device). There a missing adapter **fails** the test (`e2e/gpuLane.ts`); the plain `chromium` project ignores them. `gpu` (boot, passes, portal, stereo, render scale, temporal resolve, broken-shader isolation) is the PR lane in `ci.yml` `e2e-smoke`; `gpu-models` (`scene-depth`, `scene-semantic` — the real weights, ~220 s per depth inference on SwiftShader) runs only in `nightly-probe.yml` (#358). Never move a model spec into `gpu`: a PR lane that waits minutes per inference fails on runner load, not on regressions. Run against a dev server with `E2E_SKIP_WEBSERVER=1 E2E_BASE_URL=http://127.0.0.1:<port>` or let Playwright start one.

### Manual Testing Requirements
WebGPU rendering and canvas detection cannot be reliably tested in Vitest/jsdom. Prefer Playwright E2E / the hold-pause probe when automating; otherwise verify manually:
- `StreetView.tsx` canvas scraping
- `Renderer.ts` WebGPU pipeline
- `car/` Three.js scene (WebGPU-only asserts may skip in headless without GPU)
- Cruise mode navigation loops
- GPU panorama transitions

### Hold-Pause Manual Checklist
Run this after touching `WebGPUCanvas.tsx`, `Renderer.ts`, `useStreetView.tsx`, `StreetView.tsx`, or `src/services/maps/panoramaStability.ts` / `streetViewProbe.ts`:

1. Open DevTools console. Enable cruise mode and watch 10+ hops.
   - **Pass**: each hop holds on a frozen frame, then crossfades cleanly into the new panorama — no visible blur, no low-res tile pop-in, no torn/duplicated frame.
   - **Fail signal**: any `[StreetViewProbe] INVARIANT VIOLATION: ...` warning in the console. This means the `holdActive` guard was bypassed and live Google Maps content reached the screen.
   - You should see one `[StreetViewProbe] hold armed at T=...` / `first stable at T+...ms` / `released at T+...ms (hold total)` triple per hop, with the released delta consistent (roughly 400–1900ms: `STABILITY_MIN_DELAY_MS`..`STABILITY_MAX_WAIT_MS` plus the 250ms release crossfade) and no repeated "Stability fallback" log spam.
2. During a hop (while held), click-drag the mouse to look around. The frozen pano should pan with the drag; rain/snow/fog should keep animating. Releasing the mouse should not change which way you're facing once the new pano loads.
3. Trigger a search result, an autopilot waypoint, or a globe Orbital Drop far from the current location. Same expectation as cruise hops: hold, then clean crossfade — no blurry pop-in.
4. Optional deeper check: `window.__STREETVIEW_PROBE__.enablePixelWatch()` in DevTools, then repeat step 1. Inspect `window.__STREETVIEW_PROBE__.getWarnings()` afterward — should be empty.
5. Automated: `npm run test:e2e:keyed` (with `REACT_APP_MAPS_API_KEY`) covers hold-pause probe warnings over N hops; `npm run probe:hold-pause -- --hops=10` adds intra-hold pixel consistency. Non-zero exit / `FAIL` means a probe warning or sudden brightness jump.

### Car Spatial Correctness Manual Checklist
Run this after touching `RearviewMirror.ts`, `rearViewFeed.ts`, `useRearViewFeed.ts`, `CarInputHandler.tsx`, `CarInteriorAnimator.ts`, `carSpatialModel.ts`, `weather-post.wgsl`, `weather-post-compute.wgsl`, or `src/renderer/webgl/weatherReference.glsl.ts` (epic #171):

**World model** (`src/config/carSpatialModel.ts`): the cabin scene is the car's frame. `interiorGroup` (car rig) stays at identity; the camera hangs off `headPivot` and takes only the car-local head pose. Street View `heading`/`pitch` are derived once per frame (`car/input/cabinPovSync.ts`: `heading = carHeading − deg(headYaw)`), and the cabin FOV is the panorama's (`config/streetViewFov.ts`). Only STEER moves `carHeading` from the mouse. Automated: `src/car/__tests__/cabinRig.acceptance.test.ts`.

1. **Free-look vs chassis**
   - Enter car mode (starts in UI_INTERACT), click the cabin to grab the pointer (STEER). Hold RMB and look around the cabin and out the side windows.
   - **Pass**: dashboard / A-pillars / steering wheel stay fixed; only the outside panorama and head camera move; the outside stays registered with the window frames (no sliding). `carHeading` must not change.
   - **Fail**: chassis yaws while looking around; feeling of "fighting" the car body; scenery sliding against the frames.
   - Release RMB — mouse X steers; turning right pans the outside leftward across the windshield, the cabin doesn't move, the head drifts back to centre.
   - Tab / Esc → cursor visible, mouse wiggles change nothing, dashboard buttons click.

2. **Rearview mirror — feed OFF (default)**
   - Look up at the interior rearview glass with the dashboard **Rear** button unlit.
   - **Pass**: dark glass with a dim center band (unavailable state). It must **not** show a UV-shifted crop of the forward Street View canvas.
   - Side mirrors (`SideMirrorL` / `SideMirrorR`) follow the same honest-unavailable glass; they share the interior rearview material, never a forward-pano crop.
   - **Billing gate**: open DevTools → Network, filter `maps/api/streetview`, and drive/cruise 10+ hops. **Zero** requests must appear while the toggle is off. Any request here is a release blocker.

3. **Rearview mirror — feed ON** (`rearViewFeed.ts`, **billable** — read `BILLING_SAFETY_CHECKLIST.md` first)
   - Click **Rear** on the dashboard. The billing note under the light row should switch to `On — N requests this session`.
   - **Pass**: the glass shows real imagery of the road *behind* the car, left/right reversed like a real mirror. Driving forward should push scenery away from you in the glass, not toward you.
   - Side mirrors bind the **same** Static sample (one request, not three) when the feed is on.
   - Steer left/right without hopping: the imagery should pan to stay world-locked, then fade back to the unavailable glass once you have turned roughly a full 90° FOV away — it must not smear clamped edge texels.
   - Free-look around the cabin: the mirror must **not** move with your head (car-body space).
   - **Throttle**: watch the Network panel while cruising. Requests must be spaced ≥3s apart and must stop entirely when parked.
   - **Dedupe**: hop forward a few panoramas then back. Returning to a visited pose must be served from memory with no new request.
   - **Blockers**: toggle DevTools offline → the note reads `Paused — offline` and requests stop. Restore the network and they resume. Reload with `?quality=low` → the note reads `Unavailable at Low quality` and the glass stays in the unavailable state.
   - **Kill switch**: run `window.__REARVIEW_FEED__.kill()` in the console. Requests must stop permanently; re-clicking **Rear** must not resurrect the feed until reload.
   - **No persistence**: Application → Cache Storage must contain no `maps.googleapis.com` entries (`swPolicy` forces `network-only` for Google hosts).

4. **Night exposure**
   - Apply the Night time-of-day preset (or max night slider). Toggle headlights and dome light.
   - **Pass**: scene reads as night but road + cabin UI remain readable; headlights clearly lift the forward road; not crushed near-black.
   - Enter car mode by day, park, then press Night (and back) without hopping: the whole cabin follows at once, dash, doors, wheel and pillars included. A part that stays daylit means `PanoEnvironment.refreshMaterials` is not reaching it (three's WebGPU renderer does not watch `scene.environmentIntensity`). Automated: `PanoEnvironment.test.ts`; harness: `scripts/capture-cabin-look.mjs` with `from=0&night=1`.
   - Enter car mode and touch nothing: the cabin is drawn, at the saved seat, tint and weather, with the location on its panel. An empty windshield view or a wrong seat until something is pressed means a feed is missing `cabinEpoch` (`useCarDashboardBridge.ts`) or is mounted outside `CabinFeeds`. Automated: `useCarDashboardBridge.test.tsx`.
   - At a place where it is really night, pick Day; by day, pick Sunrise and Sunset: the cabin follows the preset, not the clock. At low sun the dash and door tops lose their noon blue and turn warm; in full rain they are grey; on a clear day they are the photo's own colour. Automated: `useCabinEnvironment.test.tsx`, `cabinLightingRamps.test.ts`.
   - Science lab at night, dome off: its pale dash and doors stay darker than the road and the cluster.
   - Look at the side, rearview and visor vanity mirrors: their glass dims with the cabin and none of them outshines the cluster (their photographs are always daylight).
   - Dome on, look up: a warm lens with a dark bezel, a soft halo on the headliner behind it, and the headliner lifted out of black but still darker than the view outside. Dome off: only the unlit fixture. Convertible: twin map lamps on the windshield header light up instead, with the switch between them; nothing hangs in the sky.
   - Dials: numerals and ticks are legible in every vehicle with gauges, at every quality tier; two flat grey discs mean something is in front of (or level with) the dial faces.
   - Night, sit back and look at the dash: each gauge ring has a tight halo in its own colour and the well between the dials stays dark (Medium and High alike). Knobs, hazard and start button face you; the button lettering is lit, not the caps. No white dot or cream patch on any screen. A thin line in the ring colour runs along the lip of the dash roll with a short wash on the face below it (Cortianics: its own red strip instead); by day the wash is gone and the line is smoked trim. The convertible's painted stripe is unbroken.
   - Low quality (`?quality=low`): the dials and needles follow the night ramp and the infotainment screen is live. No halos, breathing, clock or location panel at this tier.
   - Repeat with WebGPU default + `?weather=compute` — both live paths should stay in the same ballpark.

5. **Snow / rain fall direction (`?effect=weather`)**
   - Set snow (and rain) above 0. WebGPU default: confirm flakes fall **downward**.
   - GLSL reference (`weatherReference.glsl.ts`): same downward fall (top-origin UV; negative Y time term) — CI via `webglLookParity.test.ts`.
   - Optional: `?weather=compute` on WebGPU — same direction as fragment pass.

6. **Wipers / quality gate**
   - Rain slider to full, look down: drops sit on the windshield only. None in front of the dash, wheel or floor, at any quality tier.
   - Medium or High quality: toggle wipers from the HUD (or stalk). Blades must sweep; HUD active state matches animator (`getWiperState().enabled`).
   - Low quality: toggle still flips HUD state and blades jump to a raised static "on" pose (no full sweep animation — documented tradeoff). Off returns to park.

### Windshield Portal Manual Checklist
Run this after touching `WindowWeatherOverlay.ts`, `WindshieldPortal.ts`, `cabinPortalMaterial.ts`, `windshieldWetMask.ts`, `roadFrameRegistry.ts`, `roadFrameBinding.ts`, or the `Renderer.ts` publish block (needs a WebGPU host with a real GPU; the automated equivalent is `e2e/windshield-portal.spec.ts`):

1. **Portal live.** Car mode, WebGPU default, rain slider up. `window.__CABIN_RENDERER_PROBE__.portal` → `{ active: true, clipDistances: true, frameFormat: 'rg11b10ufloat' | 'rgba16float' }`. Droplets on the glass show a small inverted picture of the road behind them, with a dark rim and a highlight; mist thickens with fog/humidity.
2. **Wipers.** Toggle the wipers (HUD or stalk). Each stroke leaves a **clean strip behind the blade** that slowly re-wets (in ~3 s in heavy rain, ~18 s on near-dry glass); the strip follows the blade mesh. Turning the wipers off lets the glass re-wet; intermittent mode keeps re-wetting through the dwell.
3. **Fallback.** Reload with `?portal=off`, then with `?no_clip_distances`, then with `?cabin=webgl`. Each shows the hole + decal overlay (the same drops without the refraction, mist, a moving wiper sector) with **no console errors**, and the probe's `portal.reason` says why.
4. **Hold-pause.** Cruise with rain on for 10+ hops. During each hop the droplets refract the *held* frame (probe `portal.held: true`), and `window.__STREETVIEW_PROBE__.getWarnings()` stays empty. The portal must never cause a live Maps upload.
5. **Resize.** Drag the window edge while rain is on. No flash to black in the glass, no `Destroyed texture … used in a submit` validation error in the console.
6. **Night.** Night preset + rain: droplet interiors read as dark as the road around them, not as a bright daytime picture.

### WebXR Cockpit Manual Checklist
Run after touching `src/xr/`, `renderer/xrPresentFrame.ts`, the reproject tail, `cabinStereo.ts`, `cabinComposite.ts`'s formats or `bootDevice.ts`'s adapter options. Needs a WebGPU-XR browser and a headset (Chrome with `chrome://flags/#webxr-webgpu-binding` + a PC headset, Quest Browser with WebGPU-XR enabled, or visionOS Safari); the automated half is `xrSession.test.ts`, `Renderer.reproject.test.ts`, `cabinRig.acceptance.test.ts` and `e2e/gpu-foundation.spec.ts`'s split-frame tests.

1. **Detection.** `window.rendererAdapterInfo.xrCompatible` is `true` and `__STREETVIEW_PROBE__.getXr().support.state === 'available'`. In a browser without the flag the car HUD shows a disabled **Enter VR** with "Needs WebGPU-XR …"; in Firefox there is no button.
2. **Enter.** Car mode → **Enter VR**. The cabin surrounds you at the driver's seat, the road is outside the glass, the mode chip says **Steer**. `getXr().presenting` is `true` and `presentedFrames` climbs every frame. No `device lost` in the console.
3. **Look.** Turn your head 90° left: the driver door, the road beyond it, no swim between cabin and road. Roll your head: the cabin and the road roll together. Lean toward the side window: the head moves a little (≤ 20 cm), then stops — you never leave the seat. The dash and the wheel stay put.
4. **Steer.** Left stick right: the car turns right, the wheel turns, the road pans left across the windshield. Stick at rest: nothing drifts.
5. **Press.** Point the right controller at the hazard / wiper stalk / gear lever and pull the trigger: the control acts as a click would.
6. **Hop.** Cruise a few hops in the headset: the release dolly is gentle, never a lunge; `__STREETVIEW_PROBE__.getWarnings()` stays empty (no live Maps upload during a hold).
7. **Exit.** Press **Exit VR** (or the headset's system button). The screen view returns at the zoom it had, the head is centred, Tab / click lock the pointer again, the mouse steers. No `device lost`, no validation errors. Enter and exit three times in a row.
8. **Device loss.** With a session running, trigger a loss (`chrome://gpucrash` in a separate tab). The session ends, the 2D view recovers, and the button says the device was lost.

### Local Testing with Headless Chrome (GPU)
When running in a headless GPU environment (e.g., Colab with NVIDIA T4):

1. **Serve the build**
   ```bash
   npm run build   # outputs to build/
   cd build && python3 -m http.server 80
   ```
   For Playwright against that server: `E2E_SKIP_WEBSERVER=1 E2E_BASE_URL=http://127.0.0.1:80 npx playwright test`.

2. **Cesium is CDN-loaded** for GlobeView — no post-build `import.meta` sed patch is required (Vite emits native ES modules). `loadCesiumSDK()` in `src/hooks/useGlobeMode.ts` injects the jsDelivr `cesium@1.140.0` build on first globe entry; imagery/terrain is resolved by `src/services/maps/cesiumImagery.ts` (Ion token → CartoCDN fallback). The no-static-`import 'cesium'` rule and bundle budgets are documented in `docs/DEVELOPER_CONTEXT.md` § "Chunk Strategy".
3. **Google Maps API key for local testing**
   The production key has referrer restrictions. For local testing, either:
   - Add your localhost origin to the key's allowlist in Google Cloud Console, **or**
   - Spoof an allowed domain via `/etc/hosts`:
     ```bash
     echo "127.0.0.1 test.1ink.us go.1ink.us" >> /etc/hosts
     # Then serve on port 80 and access http://test.1ink.us
     ```
   - Set the key in `build/config.js` (runtime, no rebuild needed):
     ```js
     window.MAPS_API_KEY = "<your-key>";
     ```

4. **Headless Chrome launch flags for WebGPU**
   ```js
   chromium.launch({
     headless: true,
     args: [
       '--use-gl=egl',
       '--use-angle=gl-egl',
       '--enable-features=Vulkan',
       '--enable-unsafe-webgpu',
       '--ignore-gpu-blocklist',
       '--enable-gpu-rasterization',
       '--enable-zero-copy',
       '--disable-software-rasterizer',
       '--no-sandbox',
       '--disable-setuid-sandbox'
     ]
   });
   ```
   Note: WebGPU adapter availability varies by headless Chrome version and OS. The app falls back to standard Street View rendering if WebGPU is unavailable. Playwright's `playwright.config.ts` enables a lighter SwiftShader-oriented flag set suitable for CI smoke; use the stronger GPU flags above (or the hold-pause probe) when verifying WebGPU dual-pass rendering on a real GPU host.

---

## Deployment

```bash
npm run build        # outputs to build/
export DEPLOY_TOKEN='...'
MAPS_API_KEY='...' python deploy.py
```

`deploy.py` POSTs a zip of `build/` to the Contabo storage manager API. **Never commit `DEPLOY_TOKEN` or SFTP passwords** — use environment variables or GitHub Actions secrets (see `.env.deploy.example` and `.github/workflows/deploy.yml`).

**Upload in parts, `index.html` last (#358).** The 2026-10-27 failure was `400 {"detail":"There was an error parsing the body"}` on a single 46 MB POST; the last good deploy (run 6) sent 3.7 MB, and the three ONNX models (`build/models/`, ≈ 56 MiB raw of the build's ≈ 60 MiB) are what grew it. `deploy.py` now plans parts of at most `DEPLOY_PART_MAX_MB` (default 8) raw MiB, uploads `index.html` last, and when the API refuses a part with 400/413 halves it and retries; a single file refused on its own (the depth models are 19–27 MB) stops the deploy and names the file, its size and the response headers — that is the API's real body limit. Whether the API keeps files it is not re-sent (which the parts rely on) was not observable from the repo; the first multi-part deploy proves it, and `verify:live --files` checks every file arrived.

**Build identity and live verification.** `build/build-info.json` (`{sha, shortSha, version, builtAt, dirty, ref}`, `scripts/build-info.mjs`) is also inlined as `window.__SV__.build` (`src/config/buildInfo.ts`). `verify-build.sh` runs `check-build-info.mjs` (file = `package.json` version = checkout `HEAD` = main bundle); the Deploy workflow builds with `SV_REQUIRE_CLEAN=1` and ends with `npm run verify:live` (`scripts/verify-live.mjs`): the live SHA equals the deployed commit, COOP/COEP each arrive **once** (a duplicate COOP — seen live on 2026-11-26 — makes `crossOriginIsolated` false and turns the SharedArrayBuffer audio path off), and every built file is on the host. Toolchain: `npm run check:toolchain`, recipe in `docs/BUILD_ENVIRONMENT.md`; versions and tags: `docs/RELEASING.md`; sizes: `npm run report:bundle`, baseline `docs/BUNDLE_BASELINE.md`.

`python deploy.py --dry-run [--out bundle.zip]` builds and sizes the zip (total, file count, largest entries — the scene models under `build/models/` dominate) and uploads nothing; it needs no `DEPLOY_TOKEN`. Every real deploy prints the same report before the upload. Use it first when the API answers `400 {"detail":"There was an error parsing the body"}` (the 2026-10-27 failure, #358): compare the size against the last good deploy.

**`main` is protected.** Merges go through a pull request, and the `Verify` (`test-and-build`) and `build-wasm-emscripten` checks from `ci.yml` must pass — set under *Settings → Branches → Branch protection rules → main* (`Require a pull request before merging`, `Require status checks to pass`). `main` was red from 2026-10-28 to #358 unnoticed because nothing enforced this: nightly runs the dev server, and Vite does not typecheck. `Deploy` runs `verify` first, so a red `main` also blocks every deploy.

**Closed ≠ merged.** The Linear sync closes GitHub issues as `COMPLETED` without code landing (#327–#332 in October; #353, temporal road frame, on 2026-11-04 — re-filed as #360, whose motion field landed first and whose resolve is `renderer/temporal/TemporalPass.ts`). Before treating a closed roadmap issue as done, find the PR that implemented it (`gh pr list --state merged --search "<issue number>"`) and the code it names; if there is none, reopen the issue or file a successor that records the history.

---

## Code Conventions

- **TypeScript strict mode** — no `any` unless absolutely unavoidable.
- **Functional components with hooks** — no class components.
- **PascalCase** for components and types; **camelCase** for functions, variables, and files.
- **State ownership** — prefer providers and custom hooks over prop drilling.
- **useCallback** for handlers passed to children.
- **Cleanup** — always return a cleanup function from `useEffect` if you register timers, observers, or event listeners.
- **Event propagation** — `e.stopPropagation()` on **all** mouse and keyboard events inside UI overlays.
- **No raw strings** for magic numbers in shader uniforms — document layout changes in both TS and WGSL.
- **Barrel exports** — `src/hooks/index.ts`, `src/components/index.ts`, `src/views/index.ts`, etc.

---

## Security Considerations

1. **API Key Exposure**: Maps API key resolution lives in `src/app/mapsKeyUtils.ts` and `src/app/useMapsBootstrap.ts`. The `.env` file supports `REACT_APP_MAPS_API_KEY` but production keys should be injected at deploy time. Never commit additional keys.
2. **Deployment Credentials**: `DEPLOY_TOKEN` must be supplied via environment variable or GitHub Actions secret. Legacy `deploy_old.py` (hardcoded SFTP password) has been removed.
3. **CORS Audio**: The radio stream uses `crossOrigin = "anonymous"` on the HTMLAudioElement.
4. **Local Storage**: Accessibility settings, bookmarks, and snapshots are stored in `localStorage`. No encryption is applied.
5. **Script Injection**: `StreetView.tsx` dynamically injects a `<script>` tag for the Google Maps API. The URL is constructed with a template literal containing the API key.

---

## Known Limitations

1. **WebGPU Support**: Requires modern Chrome/Edge. Falls back to hidden canvas view if unavailable.
2. **Canvas Scraping Fragility**: Any Google Maps DOM restructure will silently break the canvas feed.
3. **Mobile**: WebGPU on mobile is limited; touch gestures (`useTouchControls`) and device-tuned quality presets exist but car mode is desktop-focused.
4. **Accessibility**: Keyboard navigation works globally; screen-reader support is present via `useAnnouncer` and ARIA live regions but can be enhanced.
5. **Offline**: Limited offline mode — app shell + saved snapshots/metadata via service worker and IndexedDB. Google Street View tiles are **not** cached (Maps ToS). See README § Offline Mode.
6. **API Key Exposure**: Fallback key may be visible in build-time env; prefer runtime `config.js` for production.
7. **API Rate Limits**: Maps JavaScript API and the opt-in Street View Static rearview feed are quota/billing-bound (`BILLING_SAFETY_CHECKLIST.md`). Nothing in `src/` calls the Directions API — trip routes come from an OSRM-compatible endpoint, whose public demo server is for low volume only.
10. **Routed trips**: no traffic, lane guidance or voice; routing needs the network (offline stays link-graph walking); cruise pace is Street View hop pace, so ETAs are at that pace, not road speed.
8. **Build tool**: Vite 7 (CRA removed). Relative `base: './'` preserves Contabo `/streetview` deploys; `build/static/js/main.[hash].js` layout keeps `deploy.py` key baking.
9. **Hidden Google Maps error UI flicker**: When the Maps key is invalid or referrer-blocked, Google injects `.gm-err-*` elements into the hidden Street View scraper div. Because the scraper must stay `opacity:1` for Google to keep rendering, those error elements can flash and produce visible flicker. The fix is to suppress them via CSS scoped to `.streetview-scraper` and/or remove them on `gm_authFailure`.

---

## Resources

- [Google Maps Platform Documentation](https://developers.google.com/maps/documentation)
- [WebGPU Specification](https://www.w3.org/TR/webgpu/)
- [Street View Static API](https://developers.google.com/maps/documentation/streetview)
- [WebGPU Samples](https://webgpu.github.io/webgpu-samples/)

---

## Cursor Cloud specific instructions

Single-product Vite + React project; `npm install` / `npm ci` is the only dependency step (runs automatically on VM startup). Standard commands live in **Build, Test, and Deploy Commands** above — reuse those rather than inventing new ones.

- **Run the app**: `npm start` (Vite on `http://localhost:3000`). Use `npm run lint` before pushing; CI runs lint then `npm run build`. Bundle gzip / Cesium-in-main budgets are enforced by `scripts/check-bundle-budget.sh` via `verify-build.sh`.
- **Type check**: `npm run typecheck` (`tsc -b`). **Everything**: `npm run verify`.
- **Tests**: `npm test` (Vitest, **node environment by default** — a suite that needs the DOM starts with `// @vitest-environment jsdom`). `src/setupTests.ts` registers jest-dom, `fake-indexeddb`, and polyfills `TextDecoder`/`TextEncoder`.
- **Google Maps API key is required for the CORE feature (Street View)**. With no key the app still boots and renders its full React UI, but the main canvas stays black and shows a "No Google Maps API key is configured" banner. For local dev, put a key (with `http://localhost:3000/*` in its HTTP-referrer allowlist) in `.env.local` as `REACT_APP_MAPS_API_KEY=...` or `VITE_MAPS_API_KEY=...` (gitignored) **or** set `window.MAPS_API_KEY` in `public/config.js`. `.env` is no longer tracked — never commit a real key. Vite loads env at server start, so **restart `npm start` after editing `.env.local`**.
- **Symptom → cause: stuck at "Connecting to Google Maps... 15%" with a black canvas and NO error banner.** This means the key string is valid enough to load the Maps JS library (`window.__mapsApiLoadState.status === 'ready'`) but Google fires `gm_authFailure` when the Street View panorama actually renders, so no `<canvas>` is ever produced and the loading gate never advances. The usual cause is the key's **HTTP-referrer restriction not allowing the current origin** (e.g. a key scoped to `test.1ink.us`/`go.1ink.us` will fail on `http://localhost:3000`), or disabled billing / Maps JavaScript API. Fix it in Google Cloud Console (add `http://localhost:3000/*` to the key's allowlist); it is not a code or VM bug. Note the dev server is plain **http**, so the allowlist entry must be `http://localhost:3000/*` — an `https://localhost:3000/*` entry will NOT match and still fails. To see the exact reason, capture full browser console output while loading a minimal panorama page: Google logs the precise error (`RefererNotAllowedMapError`, `ApiNotActivatedMapError`, `BillingNotEnabledMapError`, or `InvalidKeyMapError`) plus the exact "site URL to be authorized". Referrer changes can take several minutes to propagate.
- **Headless/cloud browser GPU limits** (not code bugs): the headless Chrome here reports WebGPU unavailable (`console.warn: WebGPU not supported`), so the boot probe **hard-fails** (blocking overlay; no WebGL weather session). Cesium Globe mode is interactive (camera responds to drag/zoom) but Earth textures may not load, and Car mode's Three.js interior may fail to initialize due to WebGL context contention. Full GPU rendering (WebGPU dual-pass Street View, Cesium terrain, car interior) needs a real GPU browser — verify those visually on a WebGPU-capable Chrome/Edge, not in the headless VM.
- `package-lock.json` is tracked. Prefer `npm ci` in automation (CI already does); always commit lockfile updates with dependency changes.

---

*Last Updated: October 14, 2026*
