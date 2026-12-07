# 명령어 검색 원본 디자인 사용

## Goal

- 도움말 모듈에서 `SearchableSelect`의 원본 입력·결과 디자인을 그대로 사용한다.

## Plan

- [x] 1단계: 도움말 전용 CSS와 사용자 정의 결과 렌더링을 확인한다.
- [x] 2단계: 검색 전용 스타일과 `renderOption` 재정의를 제거한다.
- [x] 3단계: 공백 검사를 수행하고 작업 기록을 갱신한다.

## Progress

- 도움말 전용 입력 CSS와 결과 `renderOption`을 제거했다. 원본 컴포넌트의 입력·결과 렌더링 및 스타일을 사용한다.
- `git diff --check` 통과.

## Decisions

- `SearchableSelect`에 전달하는 옵션 데이터와 검색 필터만 유지하고 표시 모양은 공용 기본값을 사용한다.

## Pending

- 없음

## Issues

- 없음

## Change Log

- 2026-12-07 — 작업 시작
- 2026-12-07 — 도움말 검색의 공용 기본 디자인 복원
