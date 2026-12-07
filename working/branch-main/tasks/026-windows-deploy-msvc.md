# Windows 배포 MSVC 환경 수정

## Goal

- FFmpeg 구성 중 링커 충돌과 Windows SDK 환경 누락을 방지한다.

## Plan

- [x] MSYS2 링커 충돌을 제거한다.
- [x] MSVC와 Windows SDK 환경을 초기화하고 검증한다.
- [x] 워크플로 검토 결과를 기록한다.

## Progress

- MSYS2의 `link.exe` 이름을 바꿔 MSVC 링커와의 충돌을 제거했다.
- MSYS2 도구 설치 후 x64 MSVC와 Windows SDK를 초기화한다. 네이티브 빌드 전에 Windows 헤더 및 `kernel32.lib`를 사용하는 작은 프로그램을 컴파일하고 링크한다.
- 로컬 YAML 파싱과 `git diff --check`를 통과했다.

## Decisions

- 배포 워크플로에서 두 가설에 대응한다.

## Pending

- 없음.

## Issues

- Windows 러너 동작은 로컬에서 확인할 수 없어 [배포 전 점검 목록](../../../pre-release.md)에 기록했다.

## Change Log

- 2026-12-07 — 수정 및 로컬 정적 검증 완료
