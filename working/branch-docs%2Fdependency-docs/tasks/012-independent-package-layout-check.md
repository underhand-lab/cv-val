# 분석 확장과 공용 패키지의 독립 위치 검토

## Goal

- 프론트엔드와 백엔드 밖에서 패널 모듈, Wasm 플러그인, 공용 코드를 관리할 수 있는지 확인한다.

## Plan

- [x] 패널 등록과 호스트 의존성 확인
- [x] Wasm 소스와 배포 산출물의 위치 확인
- [x] 독립 디렉터리 구조와 이전 조건 기록

## Progress

- 내장 패널 구현은 UI 타입과 공통 렌더러를 사용한다. 루트 패키지로 옮기려면 프론트엔드 내부 경로를 직접 참조하는 대신 UI 패키지의 지정된 계약을 사용해야 한다. 패널 등록과 앱 조립은 호스트가 담당한다.
- Wasm 분석 플러그인 소스는 이미 frontend/backend 밖의 scripts/model-packages/analysis-plugins에 있다. 빌드 스크립트가 public/external/plugins의 패키지를 만들고 앱이 이를 배포한다.
- 공용 도메인 타입이나 파일 포맷 코덱은 런타임 API를 사용하는 어댑터에서 분리할 수 있다.

## Decisions

- 제안 구조는 루트 packages의 ui-kit, panel-modules, analysis-plugins, analysis-contracts와 필요 시 file-codecs다. 플랫폼 접근과 서비스 조립은 각 호스트가 담당한다.
- 가능 여부를 검토하는 요청으로 처리했다.

## Pending

- 없음

## Issues

- 구현과 빌드 변경은 수행하지 않았다.

## Change Log

- 2026-12-05 — 독립 위치 검토 및 기록 완료
