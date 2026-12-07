# 명령 검색 결과 목록 복원

## Goal

- 검색어 입력 시 `SearchableSelect`의 기본 검색 결과 목록을 표시한다.
- 기본 가이드와 선택 명령 설명은 검색창 아래 본문에 표시한다.

## Plan

- [x] 1단계: 검색 결과가 숨겨진 지점과 현재 선택 동작을 확인한다.
- [x] 2단계: `SearchableSelect` 결과 팝오버를 복원하고 검색 결과 선택을 연결한다.
- [x] 3단계: 타입 검사와 데스크톱 렌더러 빌드로 확인한다.
- [x] 4단계: 작업 기록과 브랜치 색인을 갱신한다.

## Progress

- `hideResults` 옵션을 제거해 공용 `SearchableSelect`의 검색 결과 팝오버를 복원했다. 결과 선택 시 검색어를 비우고 하단 설명을 갱신한다. 검색 중에는 기본 가이드와 이전 상세를 숨긴다.
- `npm run typecheck`, `npm run build:electron:bundle`, `git diff --check` 통과.

## Decisions

- 검색 목록은 공용 `SearchableSelect` 원본 표시를 사용하고, 결과 선택 시 하단 상세 내용을 갱신한다.

## Pending

- 없음

## Issues

- 없음

## Change Log

- 2026-12-07 — 작업 시작
- 2026-12-07 — 검색 결과 목록 복원과 데스크톱 빌드 확인
