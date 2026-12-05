# PR 검증 캐시 적용

## Goal

- PR 검증에서 Rust 빌드 결과를 재사용하고 Electron 바이너리 다운로드를 생략한다.

## Plan

- [x] 기존 테스트 경로와 캐시 설정 확인
- [x] PR 및 main 검증 워크플로 수정
- [x] 워크플로 구조와 기존 테스트 진입점 검증

## Progress

- Cargo 출력 경로와 Electron 설치 스크립트의 환경 변수를 확인했다. 워크플로 구조 검증, macOS arm64에서의 npm test 및 git diff --check를 통과했다.

## Decisions

- main 푸시와 PR에서 동일한 Ubuntu 작업을 실행해 캐시 설정을 공유한다.

## Pending

- 없음

## Issues

- GitHub Actions의 캐시 적중률 및 소요 시간은 로컬에서 측정할 수 없다.

- 로컬 빌드의 기존 QTKit 링크 경고는 [배포 전 점검 목록](../../../pre-release.md#3단계)에 기록돼 있다.

## Change Log

- 2026-12-05 — 워크플로 적용 및 로컬 검증 완료
