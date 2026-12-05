# 배포 자산 위치와 패널 모듈 계약 검토

## Goal

- assets 아래 확장 배치와 AnalysisModule 계약의 소유 위치를 검토한다.

## Plan

- [x] 현재 assets와 배포 산출물의 위치 확인
- [x] AnalysisModule 타입의 사용처와 의존성 확인
- [x] 소스와 산출물의 배치 기준 기록

## Progress

- 현재 루트 assets의 추적 파일은 앱 아이콘이다. 설치 가능한 기본 Wasm 패키지는 public/external/plugins에 생성되어 브라우저와 Electron 배포에서 사용된다.
- AnalysisModule과 뷰·설정 props는 React와 CVValData에 의존하며, 내장 패널과 외부 모듈 로더 및 패널 호스트가 공유한다.

## Decisions

- 배포용 플러그인, 모듈, 모델 패키지에는 assets 분류가 적합하다. 소스는 루트 packages에서 관리하는 구조를 제안한다.
- AnalysisModule과 관련 props는 모듈 패키지의 공개 계약으로 두고, 모듈 로딩과 등록은 프론트엔드 호스트에 둔다.
- 설계 검토로 처리했으며 코드와 배포 경로를 변경하지 않았다.

## Pending

- 없음

## Issues

- 없음

## Change Log

- 2026-12-05 — 검토 및 기록 완료
