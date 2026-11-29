# Project Architecture

## Overview

CV-Val is a Vite-based React application that targets web, Electron desktop, and Capacitor mobile builds from a single codebase.

The current codebase is organized around three top-level layers:

* `@apps` for product-level screens, feature orchestration, and app-specific bridges
* `@packages` for reusable analysis and panel-layout primitives
* `@shared` for UI primitives, utilities, and cross-app helpers

## Current Structure

```text
src/
  main.tsx          # React bootstrap
  App.tsx           # Hash router + platform bridges
  _legacy/          # Older page implementations kept for reference

@apps/
  pages/            # App shell and top-level pages
  features/         # Domain features such as pose, ball, and bat
  common/           # App-specific bridges and handlers

@packages/
  cv-val/           # Analysis core, CLI surface, and GUI adapters/modules
  panel-layout/     # Generic panel layout system

@shared/
  bridges/          # UI bridge abstraction
  components/       # Shared UI components
  utils/            # Shared utilities
  service/          # Media / export helpers

public/
  external/models/  # Runtime model assets
  guide/            # Markdown guides
  *.md              # Home page content blocks
```

## Design Notes

* `AppPage` is the current composition root for the main product UI.
* `FeatureRegistry` acts as the feature wiring layer for detectors, analysis tools, and modules.
* `src/_legacy/pages` should be treated as historical or fallback code unless a migration explicitly targets it.
* `public/external/models` is large by design because model assets are loaded at runtime by the browser/Electron app.

## CV-Val Package Layers

```text
@packages/cv-val/
  core/             # Analysis data containers, detector contracts, shared analysis types
  cli/              # Node CLI commands, option parsing, config loading, JSON contracts
  gui/              # React modules, hooks, panel components, and browser adapters
    browser/        # Browser-only Blob/File/ImageBitmap/canvas/MediaBunny processing
```

Dependency direction is intentionally one-way:

* `core` must not import `cli` or `gui`.
* `core` must not import React, DOM, or Electron runtime APIs.
* `cli` may import `core`, but must not import `gui`.
* `gui` may import `core`, but must not import `cli`.

Public imports should use the explicit aliases:

* `@cv-val/core/*`
* `@cv-val/cli/*`
* `@cv-val/gui/*`

## Data Flow

1. A user loads a video or analysis file through `AppPage`.
2. `useAppLogic` routes the file by extension and delegates video decoding or data loading.
3. `useProcessor` wraps the browser `Processor` from `@cv-val/gui/browser/processor` and exposes processing status, progress, and errors to React.
4. The browser `Processor` converts video frames through `MediaBunnyVideoToImageList`, initializes the selected detector, and writes feature data into `CVValData`.
5. `CVValData.set()` stores primary analysis data, moves raw frame ownership into `CVValImageListManager`, and runs registered secondary analysis tools.
6. Panel modules receive the current `CVValData` and `currentFrame` from `PanelModuleContainer`.

## Module Lifecycle

Panel modules implement the `AnalysisModule` contract from `@cv-val/gui/types/analysis-module.ts`.

* `View` renders the runtime output for the current frame.
* `Settings` renders module-specific controls.
* `defaultSettings` seeds per-instance settings.
* `init` and `cleanup` are optional hooks for resources such as WebGL scenes or loaded plugins.

`ALL_AVAILABLE_MODULES` in `@apps/FeatureRegistry.ts` is the current registry for built-in modules. New modules should be registered there after their feature-local implementation is added.

## Save Formats

Feature data files use feature-specific extensions:

* `.cvp` for pose data
* `.cvbl` for ball tracking data
* `.cvbt` for bat tracking data

Unified `.cvval` files are serialized by `@cv-val/gui/browser/cvval-file-handler` as:

```text
[Header Size (4 bytes)][Header JSON][Video Blob][Analysis Blob...]
```

The header includes format version, video metadata, video blob size, and ordered analysis blob descriptors. Loading reverses this layout, restores video frames through the processor video loader, and rehydrates feature data through the matching `FeatureRegistry` entry.

## Practical Guidance

* Add new feature-specific code under `@apps/features/<domain>` when it belongs to a product flow.
* Add reusable analysis or layout primitives under `@packages`.
* Add generic UI and utility code under `@shared`.
* Prefer updating `FeatureRegistry` and the domain feature folder together when introducing a new analysis feature.
* Keep generated platform output out of broad tooling runs unless the task specifically targets those outputs.

## Platform Validation Matrix

| Area | Web | Electron | Capacitor Mobile |
| --- | --- | --- | --- |
| Video open | Browser file picker through hidden file input | Renderer picker plus main-process external file bridge | Native WebView file input after Capacitor sync |
| Analysis open | `.cvp`, `.cvbl`, `.cvbt`, `.cvval` through file input | Same extensions plus OS file association path through `electron/main.ts` | Same web flow after mobile build |
| Save | File System Access API when available, fallback IPC in Electron | `save-file-dialog` IPC handler writes selected path | Browser/WebView download or platform picker support must be checked per device |
| Native menu | Not applicable | `update-native-menu` IPC builds per-window menu | Not applicable |
| Generated folders | Not present | `out/**` is generated by electron-vite | `android/**`, `ios/**`, and `expo-app/dist/**` are generated or platform output |

## Build Asset Notes

The model assets under `public/external/models` occupy about 1 GiB. Set `VITE_WEB_MODEL_BASE_URL` when building for web to serve model files from a separate HTTP origin. The origin must allow cross-origin requests and preserve the model manifests' relative shard paths. The web build keeps the MediaPipe JavaScript/WASM runtime on the app origin. Model weights are requested when the selected detector initializes.

The GitHub Pages workflow uses the repository variable `WEB_MODEL_BASE_URL` when set, or the exact commit's raw model directory for a public repository. Web development and builds with no configured model origin use the local assets. Electron and Capacitor include all existing model assets and resolve them relative to the app for offline analysis. A configured web build measured about 40 MiB, compared with about 1 GiB for the previous web build.

See [analysis flow and frame memory](docs/analysis/frame-processing.md) for the GUI/CLI boundary, file contracts, and measured frame retention costs.

## Feature Registry Loading

`FEATURE_REGISTRY` currently creates detector instances when `@apps/FeatureRegistry.ts` is imported. The heavy model files are still loaded later by each detector's `initialize()` method, but the registry eagerly allocates detector wrapper objects for every built-in model. If startup time or memory becomes an issue, the next structural improvement should be to replace detector instances with small factory functions while keeping the same UI model labels.

## Structure Cleanup Decisions

`src/_legacy` is excluded from lint and should remain read-only reference code until a specific migration or removal task is approved. New work should target `@apps`, `@packages`, and `@shared`.

`@shared/components/ui-brick` owns reusable React UI primitives and theme variables. The application installs global layout, focus, and control rules from `variables.ts`. The same module owns theme colors, typography, spacing, radii, and control shadows. Components consume those tokens in their style props. The general, navigation, and icon buttons share one implementation.

See the [design system documentation](docs/design-system/README.md) for token values, usage, and control states.
