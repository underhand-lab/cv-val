# FFmpeg 동적 연결 전환

## Goal

- Rust 백엔드의 `ffmpeg-next` 소스 빌드 feature를 끄고 시스템 FFmpeg 라이브러리를 사용한다.

## Plan

- [x] `ffmpeg-next` feature 설정에서 `build` 제거.
- [x] Cargo feature 해석과 현재 환경의 FFmpeg 동적 링크 빌드를 확인한다.
- [ ] 배포 문서의 정적 링크 설명을 후속 작업 항목으로 기록한다.

## Progress

- 기존 설정은 `ffmpeg-next`의 `build` feature를 통해 FFmpeg를 소스에서 정적으로 빌드했다.
- `build`를 끄면 `ffmpeg-sys-next`가 pkg-config를 통해 설치된 FFmpeg 개발 라이브러리를 찾는다. 해당 라이브러리는 시스템에 존재해야 한다.
- `docs/model-packages/wasm-abi.md`에는 CLI/service가 FFmpeg를 정적 링크한다고 적혀 있어 설정과 문서가 어긋날 수 있다.
- `cargo tree -e features -i ffmpeg-sys-next --offline`에서 `build` feature가 제거된 것을 확인했다.
- 현재 macOS 시스템의 `pkg-config`가 FFmpeg 63/61 라이브러리를 찾았고, `cargo check --bin cvval-cli --offline`가 성공했다.

## Decisions

- 사용자 요청대로 Cargo feature만 변경한다. OS별 설치/패키징 경로 및 배포 문구 갱신은 이번 범위에 포함하지 않는다.

## Pending

- 현재 환경에 FFmpeg 개발 라이브러리가 설치되어 있는지와 빌드 링크 형태를 검증한다.
- 지원 OS별 런타임 라이브러리 배포 조건을 확인하고 문서를 정합화한다.

## Issues

- 없음.

## Change Log

- 2026-12-03 — 사용자 요청으로 FFmpeg 소스 빌드 feature 비활성화.
- 2026-12-03 — pkg-config 시스템 라이브러리 탐색 및 CLI 대상 Cargo check 성공.
