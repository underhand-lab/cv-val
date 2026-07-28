# Current Task

## Goal

* `todo.md`의 M2: Node Adapter와 모델 경로 항목을 수행한다.

## Plan

* [x] 현재 `working.md`, `todo.md`, CLI 구조를 확인한다.
* [x] CLI Node adapter 인터페이스와 기본 구현을 추가한다.
* [x] 모델 경로 해석과 모델 목록 명령을 추가한다.
* [x] 모델 관련 오류 코드를 CLI 계약에 반영한다.
* [x] `todo.md`와 `working.md`를 갱신하고 검증을 수행한다.

## Progress

* `CliInputAdapter`, `AnalysisStorageAdapter`, `ProgressReporter`/`Logger` 기본 구현을 추가했다.
* `ModelResolver`를 추가하고 `--model-root`, `CV_VAL_MODEL_ROOT`, config `defaults.modelRoot`, 기본 `public/external/models` 우선순위를 연결했다.
* `cv-val models` 명령을 추가했다.
* 모델 누락 오류 코드 경로를 추가했다.
* `todo.md`의 M2 항목을 완료 처리했다.
* `npm run build:cli`, `npm run test:cli:options`, `npm run test:cli`, `node scripts/run-cli.mjs models --json`, `npm run lint` 검증을 완료했다.

## Decisions

* M2는 CLI 내부 구현만 수정하고 core/gui 구조는 변경하지 않는다.

## Pending

* None.

## Issues

* 이전 작업 기준 `npm run lint`는 통과했지만 기존 React hook warning 22개가 남아 있다.
* 이전 작업 기준 `npm run build:web`는 통과했지만 기존 Vite chunk size warning이 남아 있다.
* 이번 작업 기준 `npm run lint`도 통과했지만 동일한 기존 React hook warning 22개가 남아 있다.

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
* 2026-07-28: Started M2 Node Adapter and model path implementation.
* 2026-07-28: Completed M2 Node Adapter and model path implementation.
