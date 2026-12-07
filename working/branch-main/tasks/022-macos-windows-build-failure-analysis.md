# macOS·Windows 배포 빌드 실패 분석

## Goal

- 첨부한 GitHub Actions 로그에서 OS별 최초 실패 원인을 확인한다.

## Plan

- [x] 로그에서 최초 실패와 후속 오류를 구분한다.
- [x] 워크플로 및 빌드 설정과 대조한다.
- [x] 원인과 확인 한계를 기록한다.

## Progress

- macOS는 [배포 워크플로](../../../.github/workflows/deploy.yml)가 ARM64 Rust 타깃만 설치한 뒤 Intel 타깃부터 빌드한다. Intel용 Rust 표준 라이브러리가 없어 `serde_core` 컴파일에서 E0463이 발생했다. 같은 루프의 ARM64 빌드에는 도달하지 않았다.
- Windows는 `ffmpeg-sys-next v9.1.1`이 FFmpeg 소스를 내려받은 뒤 `configure`의 MSVC C 컴파일러 테스트에서 실행 파일 생성에 실패했다. `configure failed`와 `cargo failed (101)`은 이 실패에서 이어졌다.
- Windows 워크플로는 PowerShell에서 `link.exe` 경로를 확인한다. FFmpeg는 [빌드 도구 준비 스크립트](../../../scripts/ffmpeg-build-tools.mjs)가 LLVM 및 MSYS2 경로를 추가한 환경에서 실행되므로, 이 사전 검사만으로 FFmpeg 내부의 도구 선택을 확정할 수 없다.

## Decisions

- 첨부 로그와 저장소 설정을 대조했다. 조사 범위에 맞춰 작업 기록만 갱신했다.

## Pending

- 없음.

## Issues

- Windows 첨부 로그에는 FFmpeg의 `ffbuild/config.log`가 없어 실패한 컴파일 또는 링크 명령과 실제 MSVC 진단을 확인할 수 없다. 따라서 이전 Windows 실패의 `link.exe` 충돌이 이번에도 발생했는지는 미확정이다.

## Change Log

- 2026-12-07 — 분석 완료
