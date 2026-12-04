# PR 검증 FFmpeg 라이브러리 누락 진단

## Goal

- PR 검증에서 Rust CLI 빌드가 FFmpeg 라이브러리 누락으로 실패한 정확한 경로와 원인을 기록한다.

## Plan

- [x] 1. 현재 브랜치 기록과 PR 검증 workflow를 확인한다.
- [x] 2. npm CLI 검증부터 Cargo 빌드까지 호출 경로를 추적한다.
- [x] 3. FFmpeg 의존성 설정과 개발 라이브러리 준비 경계를 대조해 실패 원인을 확정한다.
- [x] 4. 원인·영향·해결 방향을 기록하고 브랜치 색인을 갱신한다.

## Progress

- PR workflow `.github/workflows/verify-pr.yml`은 `ubuntu-latest`에서 `npm run test:cli` 등을 실행한다.
- `test:cli`는 `scripts/verify-cli-contract.mjs`를 실행하고, 이는 `scripts/run-cli.mjs`를 호출한다. 이후 `run-cli.mjs` → `build-cli.mjs` → `build-native-cli.mjs`로 이어져 Cargo를 직접 실행한다.
- `backend/rust/native/Cargo.toml`의 `ffmpeg-next = 9.1.0`은 `build` feature 없이 `format`, `codec`, `software-scaling`만 활성화한다. 따라서 ffmpeg-sys-next가 FFmpeg를 소스에서 빌드하지 않고 시스템 라이브러리를 탐색한다.
- `libavutil.pc`를 찾지 못했다는 오류는 runner에 FFmpeg 개발 패키지가 없고 pkg-config 경로에도 `.pc` 파일이 없음을 직접 나타낸다. Node 오류는 하위 Cargo 종료 코드 101을 상위 스크립트들이 전달한 결과다.

## Decisions

- 이번 요청은 원인 확인이므로 구현은 변경하지 않는다. 수정 시 PR runner에 Linux 개발 라이브러리 설치 단계를 넣거나, 기존 준비 스크립트 및 package hook을 Linux/CI 호출 경로까지 일관되게 연결해야 한다. 현재 `ensure-ffmpeg-dev.mjs`는 darwin/win32만 허용하며 Linux는 명시적으로 거부한다.
- 오류 로그에 나타난 `FFMPEG_DIR` 및 vcpkg 부재는 fallback 탐색 실패 정보다. Ubuntu runner에서는 pkg-config 개발 패키지를 제공하는 것이 핵심 경계다.

## Pending

- 수정은 사용자 요청 범위에 포함되지 않아 수행하지 않았다.

## Issues

- 현재 `prebuild:cli` lifecycle은 `npm run build:cli` 때만 보장된다. PR 검증의 `npm run test:cli` 경로는 `node scripts/run-cli.mjs`로 직접 진입하므로 그 hook을 거치지 않는다.
- 배포 workflow의 빌드 OS는 macOS/Windows이고 PR 검증은 Ubuntu다. 따라서 개발자 macOS에서의 성공 및 배포 workflow 구성만으로 PR runner의 Linux FFmpeg 개발 패키지 가용성이 확보되지 않는다.

## Change Log

- 2026-12-04 — PR Ubuntu CLI 빌드 로그와 FFmpeg 준비 경로를 추적해 실패 원인을 확정했다.
