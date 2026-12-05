# 내장 확장 이동과 저장 결과 플러그인 보완

## Goal

- apps/plugins를 정리하고 저장된 v3 결과에서 누락된 호환 플러그인만 추가 실행한다.

## Plan

- [x] 모듈 조립, 기존 포맷, Wasm 실행 계약 확인
- [x] 화면 확장과 결과 어댑터를 이동하고 이전 디렉터리 제거
- [x] 저장된 v3 결과의 누락 플러그인 실행 연결
- [x] 캐시 및 대표 실행 검증과 문서 갱신

## Progress

- 영상·편집 확장을 apps/modules로, 결과 변환을 apps/workspace/results로, 기존 계산을 브라우저 compat/tools로 옮기고 apps/plugins를 제거했다.
- 단일 .cvval의 선택적 v3 관측 영역과 기존 .pipeline.json의 결과를 다시 열 때 호환·활성 플러그인 중 저장 결과가 없는 것만 계산한다. Desktop은 NativeAnalysis 서비스, Web·Mobile은 브라우저 워커를 사용한다.
- 기존 포맷에 원본 v3 스키마·관측이 없는 경우에는 해당 Wasm 출력이 저장된 도구를 건너뛰고 나머지 기존 계산을 등록한다.
- 로컬 Web 및 Native 빌드를 통과했다. Native 빌드 후 실제 Wasm 실행, 저장 결과 건너뛰기와 비활성 플러그인 제외를 검증했다. 파일 왕복과 브라우저 호환 복원, 데이터 직렬화, Electron main/preload 번들 검증을 통과했다.

## Decisions

- 원본 v3 관측을 사용할 수 없는 파일에는 기존 계산을 하위 호환 경로로 유지한다.

## Pending

- 없음

## Issues

- 로컬 Electron GUI를 직접 열어 파일 선택과 결과 표시를 확인하지 않았다. 전체 TypeScript 검사는 기존 레거시 페이지와 WebGL Wasm 호스트 오류가 남아 있다.

## Change Log

- 2026-12-05 — 구현 및 검증 완료
