# 분석 결과 라벨과 플러그인 호환 범위 설계

## Goal

- 분석 결과 도메인을 패키지·결과·플러그인이 공유하는 target ID로 통일한다.

## Plan

- [x] 현재 v3 `targets`, CLI, 결과 스키마와 플러그인 계약을 확인한다.
- [x] 패키지 라벨, 저장 결과 라벨, 플러그인 호환 규칙을 정한다.
- [x] 아키텍처·패키지·플러그인 문서를 함께 갱신한다.
- [x] 현재 코드 미구현 범위를 명확히 기록한다.

## Progress

- 초기 설계는 별도 `analysisLabels` 필드와 `--label` 옵션을 제안했으나 사용자 명확화 후 폐기했다.
- v3 패키지와 결과의 `targets` 키가 결과 라벨이자 GUI 분석 대상이다. 플러그인 호환 조건도 같은 target ID를 사용한다.

## Decisions

- 별도 분석 방식/type 선택은 두지 않는다. 분석 대상은 선택한 패키지가 선언한 target이다.
- 같은 결과에 여러 라벨을 허용해 pose+ball 복합 결과와 복합 입력 플러그인을 지원한다.

## Pending

- CLI에서 분석할 target 지정 및 target을 제공하는 모델 선택 구현.
- Wasm 플러그인 `requiresLabels` 필터 및 기존 저장 결과 재실행 계약 구현.

## Issues

- 현재 모델 패키지 계약에 별도 `analysisLabels` 필드는 없다. 최신 UI 분석 대상 동작은 [작업 004](004-pipeline-only-type.md)와 실제 `targets` 계약을 따른다.

## Change Log

- 2026-12-03 — 분석 라벨과 플러그인 호환 규칙 설계 및 문서 갱신.
- 2026-12-03 — 별도 analysisLabels/분석 방식 설계를 폐기하고 target ID를 결과 라벨 및 GUI 분석 대상으로 확정.
