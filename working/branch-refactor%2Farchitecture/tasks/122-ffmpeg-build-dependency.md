# FFmpeg 빌드 의존성 자동 준비

## Goal

- Electron 및 CLI 네이티브 빌드 전에 FFmpeg 개발 라이브러리가 없으면 OS 패키지 매니저로 설치한다.

## Plan

- [x] 저장소 작업 지침 및 빌드/CI 경계를 기록한다.
- [x] 빌드 전 FFmpeg 개발 라이브러리 검출과 macOS/Windows 설치 스크립트를 추가한다.
- [x] package.json의 Rust 빌드 진입점에서 준비 스크립트를 호출한다.
- [x] Windows CI의 MSVC/vcpkg 경로를 확인했다.
- [x] 현재 macOS에서 준비 스크립트와 package lifecycle hook을 확인한다.
- [ ] 정적 링크 가정 문서와 macOS 런타임 dylib 패키징을 후속으로 기록한다.

## Progress

- Rust 동적 연결 변경은 [FFmpeg 동적 연결 전환](121-ffmpeg-dynamic-link.md)에서 수행했다.
- GitHub Actions 배포는 Windows/macOS runner에서 CLI와 Electron을 각각 빌드한다.
- macOS는 `pkg-config`를 사용하고 MSVC Windows target은 `ffmpeg-sys-next`가 vcpkg를 우선 조회한다.

## Decisions

- macOS에서 `pkg-config`가 FFmpeg를 찾으면 아무 것도 설치하지 않고, 누락 시 Homebrew `ffmpeg`를 설치한다.
- Windows MSVC는 `ffmpeg:x64-windows` vcpkg package를 사용한다. MSYS2 MinGW 라이브러리는 MSVC 링크 대상이 아니다.
- package.json의 `prebuild:native` 및 `prebuild:cli` hook이 네이티브 빌드 전에 준비 스크립트를 실행한다.
- Windows Actions runner의 기존 `VCPKG_INSTALLATION_ROOT`를 통해 패키지를 설치한다.
- `npm run build:native -- --help` 실행 시 `prebuild:native`가 FFmpeg 검사 후 실행됐고 native 빌드가 성공했다.
- `otool -L out/native/cvval-cli`에서 `libavutil`, `libavformat`, `libswscale`, `libavcodec`가 Homebrew `.dylib`로 동적 연결된 것을 확인했다.

## Pending

- macOS `.dylib` 런타임을 Electron 앱/CLI 산출물에 포함하는 구성은 본 개발 라이브러리 설치 범위와 분리하여 처리한다.
- 지원 OS 및 아키텍처별 패키지 매니저 가용성, 오프라인 환경을 배포 문서에서 정리한다.

## Issues

- Windows 패키지 설치는 vcpkg 네트워크 및 baseline에 의존한다.

## Change Log

- 2026-12-03 — 사용자 요청으로 빌드 시 누락 FFmpeg 개발 라이브러리 자동 준비 작업 시작.
- 2026-12-03 — MSVC target에 맞춰 Windows 설치 경로를 vcpkg로 조정.
- 2026-12-03 — macOS package hook, Rust native 빌드 및 동적 링크 결과 확인.
