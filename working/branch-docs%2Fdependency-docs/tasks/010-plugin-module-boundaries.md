# 플러그인과 모듈 분리 가능 여부 확인

## Goal

- apps/plugins의 활성 사용처와 설치형 Wasm 또는 패널 모듈로의 분리 가능성을 확인한다.

## Plan

- [x] 내장 영상·편집 확장과 패널 조립 경로 확인
- [x] 분석 도구·결과 변환과 Wasm 계약 비교
- [x] 점검 결과와 이전 조건 기록

## Progress

- 영상 확장 네 개와 편집 확장 두 개는 VideoPanelModule 및 TrackEditorModules가 조립한다. 공·배트 프레임 훅은 작업 공간의 편집 미리보기에서도 사용한다. 공용 렌더링 헬퍼를 공유하면서 하위 구현을 패널 모듈 소유로 옮길 수 있다.
- 분석 tools의 계산 영역에는 배포된 Wasm 플러그인 대응 후보가 있다. 기존 파일 복원 흐름은 CVValData에서 도구를 등록하고 Wasm 계약은 스키마가 선언된 PipelineResult를 입력으로 받는다. 결과 이름·단위·수치와 기존 파일 동작이 유지되는지 확인한 뒤 대체할 수 있다.
- pipeline-targets와 pipeline-overlays는 v3 target 결과의 UI 데이터 변환, 등록 및 출처 보존을 담당한다. 앱의 결과 어댑터로 별도 관리할 수 있다.
- 설치형 패널은 AnalysisModule의 View를 제공하는 JS 파일이다. Wasm 분석 플러그인은 UI를 포함하지 않는 결과 계산 패키지다.

## Decisions

- 점검 요청으로 처리했으며 코드 이전은 수행하지 않았다.

## Pending

- 없음

## Issues

- 정적 참조와 계약을 확인했다. 계산 동등성은 검증하지 않았다.

## Change Log

- 2026-12-05 — 점검 및 기록 완료
