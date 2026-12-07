# 명령어 안내 모듈 렌더링 연결

## Goal

- 명령어 안내 모듈 패널에 도움말 컴포넌트를 실제로 표시한다.

## Plan

- [x] 1단계: 작업공간 모듈의 사용자 정의 렌더링과 포털 콘텐츠 연결을 확인한다.
- [x] 2단계: 명령어 안내 콘텐츠를 해당 모듈의 포털에 연결한다.
- [x] 3단계: 변경 범위의 공백 검사를 수행하고 기록을 갱신한다.

## Progress

- `PanelModuleContainer`는 `workspaceModules.render`에서 모듈의 `View` 대신 `PoloPanelContent` 슬롯을 표시한다. `PoloAppPanels`에 명령 안내 포털을 연결해 모듈 본문이 렌더링되도록 수정했다.
- `git diff --check` 통과. 앱 화면에서의 렌더링 확인은 수행하지 않았다.

## Decisions

- 분석·설정 패널과 같은 `PoloAppPanels` 포털 경로로 도움말 컴포넌트를 마운트한다.

## Pending

- 없음

## Issues

- 없음

## Change Log

- 2026-12-07 — 작업 시작 및 원인 확인
- 2026-12-07 — 안내 모듈 포털 연결 및 공백 검사 완료
