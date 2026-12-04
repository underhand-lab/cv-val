# macOS arm64 정적 FFmpeg Electron 패키지 확인

## Goal

- 현재 로컬 macOS arm64에서 Electron 패키지를 만들고, 패키지의 네이티브 CLI가 FFmpeg 공유 라이브러리에 의존하지 않는지 확인한다.

## Plan

- [x] 1. 로컬 Rust CLI를 빌드하고 `otool -L`로 FFmpeg 공유 라이브러리 의존성을 확인한다.
- [x] 2. macOS arm64 Electron 패키지를 만들고 포함된 네이티브 CLI의 FFmpeg 링크를 확인한다.
- [x] 3. 로컬 검증 결과와 남은 로컬 작업만 현재 작업 기록에 반영한다.

## Progress

- `ffmpeg-next 9.1.0`의 `build` feature를 활성화해 Cargo가 FFmpeg 소스를 내려받고 정적 라이브러리로 빌드하게 했다.
- 로컬 Rust 빌드 진입점은 `scripts/ffmpeg-build-tools.mjs`를 통해 필요한 빌드 도구를 준비하고 `LIBCLANG_PATH`를 전달한다. Apple Silicon에서는 Xcode 제공 libclang을 사용하며 NASM 설치를 요구하지 않는다.
- `npm test`의 데이터 직렬화 검증은 통과했다. macOS arm64 Rust CLI 빌드도 성공했고, `otool -L out/native-cli/cvval-cli`에서 FFmpeg 공유 라이브러리를 찾지 못했다.
- Electron macOS arm64 앱이 `dist/mac-arm64/cv-val.app`에 패키징됐고 `codesign --verify --deep --strict`를 통과했다. 앱 안의 `Contents/Resources/native/cvval-cli`도 `otool -L`에서 FFmpeg dylib 의존성이 없었다. 생성 앱은 ad-hoc 서명이다.
- electron-builder는 앱과 DMG를 생성했지만 ZIP 생성 단계가 끝나지 않아 명령을 중단했다. 4b 확인에 필요한 앱 패키지와 서명 검증은 완료했다.
- 당시 `npm test`는 `scripts/verify-cli-analyze.mjs`의 오래된 기본 버전 기대값 때문에 멈췄다. 해당 테스트는 이후 [135번 작업](135-cli-model-version-expectation.md)에서 매니페스트를 기준으로 비교하도록 수정했고 macOS 분석 검증을 통과했다.
- 요청한 로컬 macOS arm64 패키지 검증을 완료했다.

## Decisions

- 작업 계획에는 현재 로컬 macOS에서 실행할 항목만 둔다.
- 정적 FFmpeg 확인은 실행 파일의 `otool -L` 결과에 FFmpeg dylib가 없는지로 판단한다. Apple system frameworks와 `libiconv`는 별도 OS 제공 의존성으로 남는다.

## Pending

- `npm test`의 bundled model 버전 assertion 불일치는 별도 로컬 작업이다.

## Issues

- macOS arm64 Rust 링크 시 arm64가 없는 QTKit을 건너뛴다는 linker 경고가 출력됐지만 빌드는 성공했다. [배포 전 점검 목록](../../../pre-release.md)에 기록되어 있다.

## Change Log

- 2026-12-04 — macOS arm64 CLI 정적 FFmpeg 빌드 및 동적 의존성 확인.
- 2026-12-04 — 작업 계획을 현재 로컬 macOS에서 수행할 항목만 남기도록 정리하고 Electron 패키지 확인을 시작.
- 2026-12-04 — macOS arm64 Electron 앱과 ad-hoc 서명 검증 성공. 앱 내부 CLI에 FFmpeg 공유 라이브러리 의존성이 없음을 확인.
