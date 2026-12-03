# Rust 빌드 산출물 ignore

## Goal

- Rust crate의 빌드 산출물이 Git 변경 목록에 나타나지 않도록 한다.

## Plan

- [x] 1. 현재 브랜치 작업 색인과 ignore 규칙을 확인한다.
- [x] 2. 노출된 Cargo target 경로를 `.gitignore`에 추가한다.
- [x] 3. Git이 두 경로를 무시하는지 확인하고 작업 기록을 완료한다.

## Progress

- `backend/rust/native/target/` 및 `scripts/model-packages/analysis-plugins/target/`가 수천 개 untracked 항목으로 노출되어 있었다.
- 두 경로를 루트 `.gitignore`에 추가했다.

## Decisions

- 이번 작업에서 실제로 노출된 두 Cargo target 경로만 명시적으로 제외한다.

## Pending

- `git check-ignore`가 두 target 디렉터리의 파일을 `.gitignore` 규칙으로 확인했다.

## Issues

-

## Change Log

- 2026-12-03 — 두 Cargo target 디렉터리가 무시되는지 확인하고 작업 문서 갱신.
