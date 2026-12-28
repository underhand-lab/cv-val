# Project Architecture

## Overview

CV-Val separates analysis packages under `backend/` from the React application under `frontend/`. Shared frontend code lives in `frontend/shared`; platform-specific code lives under `frontend/desktop`, `frontend/mobile`, and `frontend/web`.

See the [frontend and backend dependency graphs](docs/dependency-graphs.md) for module dependencies, runtime boundaries, and package manifests.

## Backend

### Rust

* `backend/rust/native` is the native analysis engine and Rust CLI. The same executable provides the long-running service mode used by Electron.
* Its `frame-service` mode decodes frames on demand and keeps only the ones around the current position in memory. Electron playback does not use it yet and still reads the disk frame cache.
* Pose packages run their pre- and post-processing in Wasm and leave inference to ONNX Runtime (`wasm_onnx.rs`). Packages without `engine.onnx` still run entirely in Wasm, as browsers do.
* For longer videos it measures the CPU, GPU, and NPU once per ONNX model, picks the one expected to finish first, and keeps the result in `onnx-devices.json` in the model store.
* It owns FFmpeg video decoding, ONNX inference, model package validation/storage, and the native v3 pipeline.

### JavaScript / TypeScript

* `backend/javascript/models/pipeline` contains the shared sequential v3 runner, result contracts, and Wasm stage integration.
* `backend/javascript/models/node` owns the Node model store, catalog downloads and ZIP access used by Electron main and the Desktop worker.
* `backend/javascript/models/shared` owns model package validation and the shared Wasm runtime. The browser and Desktop workers supply their GPU hosts.
* `backend/javascript/packages/cv-val/core` contains shared JavaScript analysis data and detector contracts.
* Browser execution is hosted by the platform workers and providers described under Frontend; those modules are adapters, not a separate backend implementation.

## Frontend

### Desktop

* `frontend/desktop/electron` contains Electron main/preload processes, IPC, native service integration, and desktop video sessions.
* `frontend/desktop/navigation` contains desktop-specific navigation; shared React UI is under `frontend/shared`.

### Mobile

* Mobile uses Capacitor to host the shared web UI in iOS and Android WebViews.
* `frontend/mobile/capacitor.config.ts` configures the wrapper; `frontend/mobile/ios` and `frontend/mobile/android` are Capacitor platform projects and generated native output. The root `capacitor.config.ts` forwards to it for CLI compatibility.
* `frontend/mobile/navigation` contains mobile-specific navigation. The WebView uses the shared browser pipeline and inline worker path.

### Web

* Vite serves the React application in a desktop or mobile browser.
* `frontend/web` contains web-specific UI such as browser navigation. `frontend/shared/apps/browser-analysis/browser-core.ts` and its workers provide browser video and inference execution using WebGPU → WebGL → WASM fallback.

## Shared UI and Product Code

* `frontend/shared/apps/pages` contains the product routes. `apps/workspace` owns analysis and playback orchestration, workspace controls, and settings panels. `apps/models` owns model management and storage. `apps/browser-analysis` owns the browser video core, presentation ordering, OPFS frame cache and analysis workers. `apps/workspace/results` adapts saved results. `assets/modules` contains panel composition, registration, video overlays, and editor extensions.
* `frontend/shared/packages` contains reusable analysis UI and panel-layout primitives.
* `frontend/shared/shared` contains cross-platform UI, contracts, utilities, and services.

## Repository Paths

```text
backend/
  rust/native/                       # Rust CLI/service, FFmpeg decode, ONNX and model store
  javascript/models/pipeline/        # Shared v3 JS runner and Wasm stage integration
  javascript/packages/cv-val/core/   # JS analysis data and detector contracts
  javascript/packages/cv-val/detectors/ # Shared YOLO detectors and result types
  javascript/packages/cv-val/cli/    # JS CLI/worker adapters

frontend/
  shared/src/                        # React bootstrap and app routing
  shared/apps/                       # Product routes, workspace and model adapters
  shared/packages/cv-val-ui/gui/        # Analysis UI modules and browser adapters
  shared/shared/                     # Shared UI, services and utilities
  desktop/electron/                  # Electron main/preload and IPC
  desktop/navigation/                # Desktop-specific navigation
  mobile/capacitor.config.ts         # Capacitor config (root shim preserves CLI default)
  mobile/ios/, mobile/android/       # Capacitor platform projects
  mobile/navigation/                 # Mobile-specific navigation
  web/                               # Web-specific UI, including WebNavigation

assets/
  modules/          # Built-in panel source, extensions and AnalysisModule contract

public/
  external/models/  # Runtime model assets
  guide/            # Markdown guides
  *.md              # Home page content blocks
```

Backend packages live under `backend`; frontend packages and shared UI live under `frontend/shared`. Platform-specific code and Capacitor projects live under `frontend/desktop`, `frontend/mobile`, and `frontend/web`.

## Design Notes

* `AppPage` is the current composition root for the main product UI.
* The compatibility package registers file formats. Workspace adapters transform built-in v3 targets, and Wasm plugins compute secondary results. `ModuleRegistry` registers built-in panels.
* `frontend/shared/src/_legacy/pages` should be treated as historical or fallback code unless a migration explicitly targets it.
* `public/external/models` is large by design because model assets are loaded at runtime by the browser/Electron app.

## CV-Val Package Layers

```text
backend/javascript/packages/cv-val/
  core/             # Analysis data containers, detector contracts, shared analysis types
  cli/              # JavaScript CLI/worker adapters and JSON contracts

frontend/shared/packages/cv-val-ui/gui/
  browser/          # Browser-only Blob/File/ImageBitmap/canvas/MediaBunny processing
```

Dependency direction is intentionally one-way:

* `core` must not import `cli` or `gui`.
* `core` must not import React, DOM, or Electron runtime APIs.
* `cli` may import `core`, but must not import `gui`.
* `gui` may import `core`, but must not import `cli`.

Public imports should use the explicit aliases:

* `@backend/cv-val/core/*`
* `@backend/cv-val/cli/*`
* `@cv-val-ui/gui/*`
* `@modules/*`

## Data Flow

1. `useAppLogic` opens video and analysis through the [VideoCore interface](frontend/shared/shared/video-core.ts). Desktop routes those requests through Electron IPC to the Rust service. Web and Mobile use the [browser core](frontend/shared/apps/browser-analysis/browser-core.ts); Mobile runs it in the Capacitor WebView.
2. Electron shares a disk-backed frame cache between playback and inference. The browser core shares the MediaBunny/WebCodecs frame session. Analysis waits for each next presentation index to become available.
3. The independent CLI can stream decoded frames directly to inference. For v3, CLI and browser workers share the sequential stage runner. Each platform supplies its own ONNX session and worker transport.
4. `useProcessor` relays progress and errors. Built-in v3 targets feed the existing `CVValData` overlays, while the timeline reads observations directly from the v3 result. Custom targets use the schema and display label supplied by their package.

See the [frame processing documentation](docs/analysis/frame-processing.md) and [analysis architecture](docs/video-analysis-architecture.md) for details.

## Module Lifecycle

Panel modules implement the `AnalysisModule` contract from `@modules/types/analysis-module.ts`.

* `View` renders the runtime output for the current frame.
* `Settings` renders module-specific controls.
* `defaultSettings` seeds per-instance settings.
* `init` and `cleanup` are optional hooks for resources such as WebGL scenes or loaded plugins.

`ALL_AVAILABLE_MODULES` in [ModuleRegistry.ts](assets/modules/ModuleRegistry.ts) registers built-in panels by their persisted IDs. Place new panel implementations in `assets/modules` and register them there. Built-in video overlays and editor extensions live under the same modules directory. [OverlayRegistry.ts](assets/modules/OverlayRegistry.ts) registers the video overlays by their persisted IDs.

Secondary Wasm analysis plugins follow the [analysis plugin contract](docs/analysis/wasm-plugin-contract.md).

## Save Formats

A v3 `.pipeline.json` file contains package identity, target schemas and hashes, and frame observations with display timestamps. The app validates and opens it without a video or installed model. The [package documentation](docs/model-packages/README.md) describes the contract.

Legacy feature data files use feature-specific extensions:

* `.cvp` for pose data
* `.cvbl` for ball tracking data
* `.cvbt` for bat tracking data

Unified `.cvval` files use this single-file layout:

```text
[Header Size (4 bytes)][Header JSON][Video Blob][Analysis Blob...][Optional v3 Pipeline JSON]
```

The header includes the format version, video metadata, video size, ordered analysis sections, timeline events, and plugin results. Both platforms use the same header and section checks. Desktop splits the file into a backend-managed analysis cache and uses the existing frame cache for video playback. Web and Mobile read the same sections through the browser compatibility package. Both restore registered data formats. The optional `pipelineSize` header field marks a trailing v3 observation section. When present, the app reuses saved outputs and runs enabled compatible plugins with missing outputs. Desktop uses the native service and Web and Mobile use the browser worker. Files without v3 observations register legacy calculation tools.

## Practical Guidance

* Add product workflow state and controls under `frontend/shared/apps/workspace`. Put reusable UI in `frontend/shared/shared` or a package.
* Add frontend UI/layout packages under `frontend/shared/packages` and JavaScript backend packages under `backend/javascript/packages`.
* Add generic UI and utility code under `frontend/shared/shared`.
* Register compatible file formats in `packages/cv-val-ui/compat` and v3 target adapters in `apps/workspace/results`. Wire a video overlay through the panel composition in `assets/modules`. A v3 package can introduce a custom target through its manifest and schema.
* Keep generated platform output out of broad tooling runs unless the task specifically targets those outputs.

## Frontend Platform Matrix

| Area | Web | Desktop | Mobile (Capacitor) |
| --- | --- | --- | --- |
| Video open | Browser file picker through hidden file input | Renderer picker plus main-process external file bridge | Native WebView file input after Capacitor sync |
| Analysis open | `.cvp`, `.cvbl`, `.cvbt`, `.cvval` through file input | Same extensions plus OS file association path through `frontend/desktop/electron/main.ts` | Same web flow after mobile build |
| Save | File System Access API when available, fallback IPC in Electron | `save-file-dialog` IPC handler writes selected path | Browser/WebView download or platform picker support must be checked per device |
| Native menu | Not applicable | `update-native-menu` IPC builds per-window menu | Not applicable |
| Platform integration | Browser APIs | Electron main/preload and IPC | Capacitor plugins and WebView bridges |
| Platform projects | `frontend/web` | Electron configuration in `frontend/desktop/electron` | `frontend/mobile/capacitor.config.ts`, `frontend/mobile/ios/**`, and `frontend/mobile/android/**` |

## Build Asset Notes

Web builds write to `dist/web`. Capacitor consumes `dist/mobile`. Electron bundles run from `out/` and the packager writes release artifacts to `dist/desktop`.

The model assets under `public/external/models` occupy about 1 GiB. Set `VITE_WEB_MODEL_BASE_URL` when building for Web or Mobile to serve model files from a separate HTTP origin. The origin must allow cross-origin requests and preserve the model manifests' relative shard paths. Web and Mobile keep the MediaPipe JavaScript/WASM runtime on the app origin. Model weights are requested when the selected detector initializes.

The GitHub Pages workflow uses the repository variable `WEB_MODEL_BASE_URL` when set, or the exact commit's raw model directory for a public repository. Web development and builds with no configured model origin use the local assets. Desktop and Mobile builds include all existing model assets and resolve them relative to the app for offline analysis. A configured Web build measured about 40 MiB, compared with about 1 GiB for the previous Web build.

See [analysis flow and frame memory](docs/analysis/frame-processing.md) for the GUI/CLI boundary, file contracts, and measured frame retention costs.

## Structure Cleanup Decisions

`frontend/shared/src/_legacy` is excluded from lint and should remain read-only reference code until a specific migration or removal task is approved. New work should target `frontend/shared/apps`, `frontend/shared/packages`, and `frontend/shared/shared`.

`frontend/shared/shared/components/ui-brick` owns reusable React UI primitives and theme variables. The application installs global layout, focus, and control rules from `variables.ts`. The same module owns theme colors, typography, spacing, radii, and control shadows. Components consume those tokens in their style props. The general, navigation, and icon buttons share one implementation.

See the [shared design principles](docs/design-system/README.md) and [frontend UI implementation guide](frontend/docs/design-system/README.md) for design guidance, token values, usage, and control states.
