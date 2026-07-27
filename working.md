# Current Task

## Goal

* `todo.md`의 cv-val 패키지 구조 분리를 완료한다.

## Plan

* [x] 현재 `working.md`, `todo.md`, `@packages/cv-val` 구조를 확인한다.
* [x] `core`, `cli`, `gui`, `gui/browser` 목표 구조로 파일을 이동한다.
* [x] import 경로와 공개 alias 사용 정책을 반영한다.
* [x] core에서 GUI/browser 런타임 의존을 제거한다.
* [x] 문서와 TODO를 갱신하고 검증을 수행한다.

## Progress

* `@packages/cv-val/core`에 data, detector contract, shared core types를 배치했다.
* `@packages/cv-val/gui`에 React component, hooks, modules, GUI types를 배치했다.
* `@packages/cv-val/gui/browser`에 browser `Processor`와 `.cvval` browser file handler를 배치했다.
* 기존 `@packages/cv-val/data|detector|component|hooks|modules|types` import를 `@cv-val/core/*` 또는 `@cv-val/gui/*`로 갱신했다.
* `ARCHITECTURE.md`에 cv-val package layer와 의존 방향 규칙을 문서화했다.
* `todo.md`의 M1.5 항목을 완료 처리했다.

## Decisions

* `core`는 `cli`/`gui`를 import하지 않는다.
* `cli`는 `core`만 사용하고 `gui`를 import하지 않는다.
* 브라우저 `Blob`, `File`, `ImageBitmap`, `canvas`, MediaBunny 처리기는 `gui/browser`에 둔다.
* `CVValData.toBlob/loadFromFile`은 제거하고 `@cv-val/gui/browser/cvval-file-handler` helper로 대체한다.
* core locale 등록은 직접 i18n import 대신 `setCVValLocaleRegistrar` callback으로 연결한다.

## Pending

* None.

## Issues

* `npm run lint`는 통과했지만 기존 React hook warning 22개가 남아 있다.
* `npm run build:web`는 통과했지만 기존 Vite chunk size warning이 남아 있다.

## Change Log

* 2026-07-27: Documentation analysis task created.
* 2026-07-27: Updated `README.md` and `todo.md`; recorded lint verification failure.
* 2026-07-27: Electron startup error investigation started.
* 2026-07-27: Fixed Electron updater import/initialization and fullscreen IPC handler; verified Electron dev startup.
* 2026-07-27: Started processing `todo.md`.
* 2026-07-27: Completed `todo.md` implementation, documentation, and verification pass.
* 2026-07-27: Started CLI support planning documentation task.
* 2026-07-27: Completed CLI support TODO documentation.
* 2026-07-27: Completed the CLI requirements definition section in `todo.md`.
* 2026-07-27: Started the analysis core separation section in `todo.md`.
* 2026-07-27: Completed the analysis core separation section in `todo.md`.
* 2026-07-27: Started the CLI entrypoint and command task sections in `todo.md`.
* 2026-07-27: Completed the CLI entrypoint and command task sections in `todo.md`.
* 2026-07-27: Started the AI-friendly interface and config file sections in `todo.md`.
* 2026-07-27: Completed the AI-friendly interface and config file sections in `todo.md`.
* 2026-07-27: Started the model path, testing, and documentation sections in `todo.md`.
* 2026-07-27: Completed the model path, testing, and documentation sections in `todo.md`.
* 2026-07-27: Started completing all remaining unchecked `todo.md` items.
* 2026-07-27: Completed all remaining unchecked `todo.md` items.
* 2026-07-27: Renamed completed CLI planning document to `plan.md` and created new implementation `todo.md`.
* 2026-07-27: Started M1 data-file CLI implementation.
* 2026-07-27: Completed M1 data-file CLI implementation and verification.
* 2026-07-27: Started documenting cv-val package structure split task.
* 2026-07-27: Added M1.5 cv-val package structure split tasks to `todo.md`.
* 2026-07-27: Completed cv-val package structure split.
