# 중복 결과 라벨 확인과 분석 대상별 패키지 선택

## Goal

- CVValData의 기존 결과 라벨을 교체하기 전에 분석 여부를 확인하고 마지막 분석 패키지 정보를 보여준다.
- GUI 분석 대상을 v3 패키지의 `targets`에서 읽어 해당 target을 제공하는 패키지만 표시한다.

## Plan

- [x] CVValData, PipelineResult, 모델 카탈로그 및 분석 모달의 현재 데이터 흐름을 확인한다.
- [x] CVValData에 라벨별 분석 패키지 출처를 보존하고 pipeline 결과 적용/불러오기에 연결한다.
- [x] 기존 라벨과 새 패키지의 라벨이 겹치면 분석 전에 확인 문구를 표시한다.
- [x] `targets` 키를 분석 대상 선택지 및 패키지 필터로 사용한다.
- [x] 변경 범위의 타입/문서 정합성을 살펴 작업 기록을 갱신한다.

## Decisions

- 결과 라벨과 GUI 분석 대상은 v3 패키지/결과의 같은 `targets` 키다.
- 별도 패키지 `type` 및 type 선택지는 두지 않는다. v1·v2 패키지는 지원하지 않는다.

## Progress

- CVValData에 result label 집합과 label별 package ID/version 출처를 추가했다. Pipeline 결과 적용 시 모든 target label을 등록하며 기존 결과 불러오기에서는 PipelineResult의 출처로 경고를 구성한다. 일반 `set()`은 기존 출처를 지우고 새 결과 라벨을 등록한다.
- 겹치는 라벨이 있으면 확인창에 라벨, 이전 패키지 ID/version, 새 패키지 ID/표시 이름을 보여준다. 거절하면 분석을 시작하지 않는다.
- 분석 대상은 번들·설치 v3 패키지의 `targets` 키에서 동적으로 만들고, 선택한 target이 선언된 패키지만 보여준다. 내부 실행 경로는 사용자 선택 항목으로 노출하지 않는다.
- 프레임·패키지 README 문서를 갱신했다. `git diff --check`와 번역 JSON 파싱을 확인했다. 빌드/테스트는 실행하지 않았다.

## Change Log

- 2026-12-03 — 중복 라벨 확인 및 패키지 분석 대상 기반 GUI 필터 구현 완료.
