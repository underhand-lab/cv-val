# Windows Electron·CLI 배포 빌드 수정

## Goal

- Windows에서 ONNX Runtime 설치와 MSVC 환경 초기화 실패를 해결한다.

## Plan

- [x] 실패 경로와 기존 네이티브 빌드 진입점을 확인한다.
- [x] Windows npm 실행과 MSVC 환경 준비를 수정한다.
- [x] CLI 폴백의 중복 환경 준비를 제거하고 로컬에서 검증한다.
- [x] 검증 결과와 환경 제한을 기록한다.

## Progress

- Windows 네이티브 빌드에서 npm CLI JavaScript 파일을 Node로 직접 실행한다.
- Windows 환경 변수 이름을 정규화하고, MSVC 폴백에서 cmd 인용을 유지하며 실패 시 stderr를 표시한다.
- ONNX Runtime이 없는 CLI 빌드는 네이티브 빌드에서 생성된 실행 파일을 그대로 사용한다.
- Windows npm 실행 인자와 MSVC 초기화·PATH 전달을 모의 검증했다. 격리된 CLI 폴백에서 중복 도구 준비 없이 실행 파일과 런타임을 복사하는 것을 확인했다.
- macOS arm64에서 기존 ONNX Runtime을 지정한 `npm run build:electron`과 `npm run dist:cli`가 성공했다. 수정 스크립트의 Node 문법 검사와 `git diff --check`도 통과했다.

## Decisions

- npm 스크립트에서는 전달된 npm CLI 경로를 사용하고, 직접 실행 시 Node 설치에 포함된 npm CLI 경로를 사용한다.
- macOS 오프라인 npm 캐시에서 설치할 수 없어 Electron 빌드의 런타임 입력에는 기존 로컬 산출물을 사용했다.

## Pending

- [배포 전 점검 목록](../../../pre-release.md)에 Windows 실환경 패키징 검증을 기록했다.

## Issues

- 현재 macOS 환경에서 Windows CI 패키징과 실제 cmd 동작을 검증할 수 없다.

## Change Log

- 2026-12-07 — 구현 및 로컬 검증 완료
