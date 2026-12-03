# GUI 플러그인 결과 연결 및 최종 통합

## Goal

- Rust service의 Wasm 플러그인 설치·실행 결과를 GUI의 분석 도구 및 비주얼라이저에서 사용할 수 있게 한다.

## Plan

- [x] JavaScript 플러그인 업로드 흐름과 Wasm 플러그인 관리 흐름의 현재 UI 경계를 확인한다.
- [x] 설치된 Wasm 플러그인 목록·활성 상태·제거 동작을 기존 도구 관리 UI에 연결한다.
- [x] 분석 완료 후 플러그인 ID 키의 JSON object를 CVValData에 저장하고 갱신 이벤트를 전달한다.
- [x] 플러그인 객체를 비주얼라이저에 노출할 수 있는 어댑터 또는 전용 시각화 경계를 구현한다.
- [x] 서비스 진행·실패·취소 상태와 플러그인 단위 오류를 UI에 연결한다.
- [x] CLI·service·GUI에서 설치, 호환성, 결과 저장, 재실행 동작을 통합 확인한다.

## Progress

- 현재 GUI의 사용자 JavaScript 모듈 로더는 Wasm 플러그인 계약과 별도 흐름이다.
- 새 Wasm 플러그인 관리 모달에서 ZIP 설치, 설치 목록 및 제거를 제공한다. service 상태 이벤트와 플러그인별 오류를 앱 UI에 표시한다.
- `CVValData`는 `pluginResults` 객체 맵에 JSON 값을 plugin ID로 저장한다. `.cvval` 헤더와 pipeline 결과의 `analysisTools`를 통해 저장/복원한다.
- sessionId와 analysisVersion을 확인하고 현재 세션과 일치하는 결과만 적용한다. 비주얼라이저는 `CVValData.getPluginResult(id)`로 결과 객체를 읽는다.
- `npm run build:web` 성공으로 웹 번들 통합을 확인했다.

## Decisions

- 플러그인 결과 딕셔너리 키는 플러그인 ID로 고정한다.
- 비주얼라이저만 UI 표현을 담당하며 플러그인 Wasm에는 UI 접근을 제공하지 않는다.
- 기존 `IAnalysisTool`에 맞춘 배열 어댑터는 추가하지 않는다. 결과 객체를 읽는 accessor를 시각화 경계로 사용한다.

## Pending

- 없음.

## Issues

- 없음.

## Change Log

- 2026-12-03 — 작업 정의.
- 2026-12-03 — GUI 관리·결과 저장/복원·세션 확인·상태 표시 경로 구현.
