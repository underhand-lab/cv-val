# 내장 모듈을 assets로 이동

## Goal

- 내장 패널과 확장, 공통 모듈 구현, AnalysisModule 계약을 루트 assets/modules에서 관리한다.

## Plan

- [x] 내장 모듈과 계약의 참조 및 빌드 경로 확인
- [x] 모듈 소스 이동, 별칭·등록부·문서 갱신
- [x] 대표 빌드와 모듈 등록 검증

## Progress

- 내장 패널 등록·조립, 공통 패널 구현, 영상·편집 확장, 전용 프레임 훅, AnalysisModule 계약을 assets/modules에 모았다. Vite, Electron 및 TypeScript에서 @modules를 사용하며 문서 경로를 갱신했다.
- Web 빌드, 호환 캐시·오버레이 검증, 패널 ID와 등록 순서, 문서 링크 및 이전 참조 검색을 통과했다.

## Decisions

- assets/modules는 빌드 대상 소스 디렉터리로 사용한다.
- 기존 패널 ID 및 등록 순서를 유지한다.

## Pending

- 없음

## Issues

- 없음

## Change Log

- 2026-12-05 — 이동 및 로컬 검증 완료
