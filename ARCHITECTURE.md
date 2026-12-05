# Project Architecture

## Overview

CV-Val separates analysis packages under `backend/` from the React application under `frontend/`. Shared frontend code lives in `frontend/shared`; platform-specific code lives under `frontend/desktop`, `frontend/mobile`, and `frontend/web`.

## Backend

### Rust

* `backend/rust/native` is the native analysis engine and Rust CLI. The same executable provides the long-running service mode used by Electron.
* It owns FFmpeg video decoding, ONNX inference, model package validation/storage, and the native v3 pipeline.

### JavaScript / TypeScript

* `backend/javascript/models/pipeline` contains the shared sequential v3 runner, result contracts, and Wasm stage integration.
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
* `frontend/web` contains web-specific UI such as browser navigation. `frontend/shared/apps/models/browser-core.ts` and its workers provide browser video and inference execution using WebGPU → WebGL → WASM fallback.

## Shared UI and Product Code

* `frontend/shared/apps` contains product screens, feature orchestration, model UI, and app-specific bridges.
* `frontend/shared/packages` contains reusable analysis UI and panel-layout primitives.
* `frontend/shared/shared` contains cross-platform UI, contracts, utilities, and services.

## Repository Paths

```text
backend/
  rust/native/                       # Rust CLI/service, FFmpeg decode, ONNX and model store
  javascript/models/pipeline/        # Shared v3 JS runner and Wasm stage integration
  javascript/packages/cv-val/core/   # JS analysis data and detector contracts
  javascript/packages/cv-val/cli/    # JS CLI/worker adapters

frontend/
  shared/src/                        # React bootstrap and app routing
  shared/apps/                       # Product UI, features, browser core and bridges
  shared/packages/cv-val/gui/        # Analysis UI modules and browser adapters
  shared/packages/panel-layout/      # Reusable panel layout
  shared/shared/                     # Shared UI, services and utilities
  desktop/electron/                  # Electron main/preload and IPC
  desktop/navigation/                # Desktop-specific navigation
  mobile/capacitor.config.ts         # Capacitor config (root shim preserves CLI default)
  mobile/ios/, mobile/android/       # Capacitor platform projects
  mobile/navigation/                 # Mobile-specific navigation
  web/                               # Web-specific UI, including WebNavigation

public/
  external/models/  # Runtime model assets
  guide/            # Markdown guides
  *.md              # Home page content blocks
```

Backend packages live under `backend`; frontend packages and shared UI live under `frontend/shared`. Platform-specific code and Capacitor projects live under `frontend/desktop`, `frontend/mobile`, and `frontend/web`.

## Design Notes

* `AppPage` is the current composition root for the main product UI.
* `FeatureRegistry` acts as the feature wiring layer for detectors, analysis tools, and modules.
* `frontend/shared/src/_legacy/pages` should be treated as historical or fallback code unless a migration explicitly targets it.
* `public/external/models` is large by design because model assets are loaded at runtime by the browser/Electron app.

## CV-Val Package Layers

```text
backend/javascript/packages/cv-val/
  core/             # Analysis data containers, detector contracts, shared analysis types
  cli/              # JavaScript CLI/worker adapters and JSON contracts

frontend/shared/packages/cv-val/gui/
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
* `@cv-val/gui/*`

## Data Flow

1. `useAppLogic` opens video and analysis through the [VideoCore interface](frontend/shared/shared/video-core.ts). Desktop routes those requests through Electron IPC to the Rust service. Web and Mobile use the [browser core](frontend/shared/apps/models/browser-core.ts); Mobile runs it in the Capacitor WebView.
2. Electron shares a disk-backed frame cache between playback and inference. The browser core shares the MediaBunny/WebCodecs frame session. Analysis waits for each next presentation index to become available.
3. The independent CLI can stream decoded frames directly to inference. For v3, CLI and browser workers share the sequential stage runner. Each platform supplies its own ONNX session and worker transport.
4. `useProcessor` relays progress and errors. Built-in v3 targets feed the existing `CVValData` overlays, while the timeline reads observations directly from the v3 result. Custom targets use the schema and display label supplied by their package.

See the [frame processing documentation](docs/analysis/frame-processing.md) and [analysis architecture](docs/video-analysis-architecture.md) for details.

## Module Lifecycle

Panel modules implement the `AnalysisModule` contract from `@cv-val/gui/types/analysis-module.ts`.

* `View` renders the runtime output for the current frame.
* `Settings` renders module-specific controls.
* `defaultSettings` seeds per-instance settings.
* `init` and `cleanup` are optional hooks for resources such as WebGL scenes or loaded plugins.

`ALL_AVAILABLE_MODULES` in `frontend/shared/apps/FeatureRegistry.ts` is the current registry for built-in modules. New modules should be registered there after their feature-local implementation is added.

## Save Formats

A v3 `.pipeline.json` file contains package identity, target schemas and hashes, and frame observations with display timestamps. The app validates and opens it without a video or installed model. The [package documentation](docs/model-packages/README.md) describes the contract.

Legacy feature data files use feature-specific extensions:

* `.cvp` for pose data
* `.cvbl` for ball tracking data
* `.cvbt` for bat tracking data

Unified `.cvval` files are serialized by `@cv-val/gui/browser/cvval-file-handler` as:

```text
[Header Size (4 bytes)][Header JSON][Video Blob][Analysis Blob...]
```

The header includes format version, video metadata, video blob size, and ordered analysis blob descriptors. Loading reverses this layout, restores video frames through the processor video loader, and rehydrates feature data through the matching `FeatureRegistry` entry.

## Practical Guidance

* Add new feature-specific code under `frontend/shared/apps/features/<domain>` when it belongs to a product flow.
* Add frontend UI/layout packages under `frontend/shared/packages` and JavaScript backend packages under `backend/javascript/packages`.
* Add generic UI and utility code under `frontend/shared/shared`.
* Update `FeatureRegistry` when introducing a built-in feature, overlay, or domain tool. A v3 package can introduce a custom target through its manifest and schema.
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

The model assets under `public/external/models` occupy about 1 GiB. Set `VITE_WEB_MODEL_BASE_URL` when building for Web or Mobile to serve model files from a separate HTTP origin. The origin must allow cross-origin requests and preserve the model manifests' relative shard paths. Web and Mobile keep the MediaPipe JavaScript/WASM runtime on the app origin. Model weights are requested when the selected detector initializes.

The GitHub Pages workflow uses the repository variable `WEB_MODEL_BASE_URL` when set, or the exact commit's raw model directory for a public repository. Web development and builds with no configured model origin use the local assets. Desktop and Mobile builds include all existing model assets and resolve them relative to the app for offline analysis. A configured Web build measured about 40 MiB, compared with about 1 GiB for the previous Web build.

See [analysis flow and frame memory](docs/analysis/frame-processing.md) for the GUI/CLI boundary, file contracts, and measured frame retention costs.

## Feature Registry Loading

`FEATURE_REGISTRY` currently creates detector instances when `frontend/shared/apps/FeatureRegistry.ts` is imported. The heavy model files are still loaded later by each detector's `initialize()` method, but the registry eagerly allocates detector wrapper objects for every built-in model. If startup time or memory becomes an issue, the next structural improvement should be to replace detector instances with small factory functions while keeping the same UI model labels.

## Structure Cleanup Decisions

`frontend/shared/src/_legacy` is excluded from lint and should remain read-only reference code until a specific migration or removal task is approved. New work should target `frontend/shared/apps`, `frontend/shared/packages`, and `frontend/shared/shared`.

`frontend/shared/shared/components/ui-brick` owns reusable React UI primitives and theme variables. The application installs global layout, focus, and control rules from `variables.ts`. The same module owns theme colors, typography, spacing, radii, and control shadows. Components consume those tokens in their style props. The general, navigation, and icon buttons share one implementation.

See the [design system documentation](frontend/docs/design-system/README.md) for token values, usage, and control states.
