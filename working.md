# Current Task

## Goal

* `todo.md`의 M3: 단일 영상 분석 항목을 수행한다.

## Plan

* [x] 현재 `working.md`, `todo.md`, CLI/core 구조를 확인한다.
* [x] 단일 영상 분석용 `FrameSourceAdapter`와 mock frame source runner를 추가한다.
* [x] `DetectorFactory`와 mock detector를 추가한다.
* [x] `CoreAnalysisRunner`를 추가하고 `.cvp/.cvbl/.cvbt` 출력 serializer를 연결한다.
* [x] `analyze` 명령과 CLI 옵션을 추가한다.
* [x] Node 영상 디코더 후보와 의존성 도입 판단을 기록한다.
* [x] `todo.md`와 `working.md`를 갱신하고 검증을 수행한다.

## Progress

* `FrameSourceAdapter`와 `MockFrameSourceAdapter`를 추가했다.
* `DetectorFactory`와 `MockDetector`를 추가했다.
* `CoreAnalysisRunner`를 추가했다.
* `analyze` 명령과 `--type`, `--frames`, `--mock` 옵션을 추가했다.
* `scripts/verify-cli-analyze.mjs`와 `test:cli:analyze` 스크립트를 추가했다.
* `npm run test:cli:analyze`와 `npm run test:cli` 검증을 완료했다.
* Node 디코더 후보를 조사했고, 이번 범위에서는 의존성 도입을 보류하기로 했다.
* `npm run build:cli`, `npm run test:cli:options`, `npm run lint` 검증을 완료했다.
* `todo.md`의 M3 항목과 Verification 항목을 갱신했다.

## Decisions

* 실제 Node 영상 디코더 의존성은 사용자 승인 없이 추가하지 않는다.
* M3의 검증 가능한 1차 구현은 mock frame source 기반으로 구성한다.
* `analyze` 출력은 기존 CLI 파일 reader가 검증 가능한 단일 분석 파일 포맷을 사용한다.
* `fluent-ffmpeg`는 deprecated 상태라 신규 기본 의존성으로 부적합하다.
* `ffmpeg.wasm`은 WASM 기반으로 이식성은 좋지만 CLI 기본 디코더로 도입하기 전에 번들 크기와 성능 검토가 필요하다.

## Pending

* None.

## Issues

* 기존 React hook lint warning 22개가 남아 있다.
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
* 2026-07-28: Started M3 single-video analysis implementation.
* 2026-07-28: Added mock single-video analysis runner and CLI command.
* 2026-07-28: Completed M3 single-video analysis implementation and verification.
