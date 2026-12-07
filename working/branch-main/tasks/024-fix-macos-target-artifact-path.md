# macOS 타깃 빌드 산출물 경로 수정

## Goal

- ARM64 타깃으로 빌드한 네이티브 실행 파일을 올바른 Cargo 산출물 경로에서 복사한다.

## Plan

- [x] 첨부 로그와 Cargo 출력 경로를 대조한다.
- [x] 타깃 지정 여부를 반영해 산출물 경로 계산을 수정한다.
- [x] 구문 및 diff 검증 후 작업 기록을 갱신한다.

## Progress

- Cargo 빌드는 성공했으나 `build-native.mjs`가 비타깃 경로 `out/native-build/release/cvval-cli`에서 실행 파일을 찾다가 실패했다. 타깃 빌드 경로 `out/native-build/aarch64-apple-darwin/release`를 계산하도록 수정했다.

## Decisions

- 타깃이 없는 기존 빌드에서는 기존 `release` 경로를 사용한다.

## Pending

- 없음.

## Issues

- macOS GitHub Actions에서의 재빌드는 로컬 환경에서 실행할 수 없어 확인하지 못했다.

## Change Log

- 2026-12-07 — 구현 및 구문 검증 완료
