# 프론트엔드 문서 배치 및 소스 구조 검토

## Goal

- 명령 가이드를 프론트엔드 문서 디렉터리로 옮기고 네 코드 디렉터리를 `frontend/src`로 묶는 방안을 검토한다.

## Plan

- [x] 프론트엔드 문서 관례와 코드 경로 의존성을 확인한다.
- [x] 명령 가이드를 이동하고 관련 문서 링크를 수정한다.
- [x] 링크를 검증하고 구조 검토 결과를 기록한다.

## Progress

- [명령 가이드](../../../frontend/docs/frontend-commands.md)를 기존 프론트엔드 문서 폴더로 옮겼다. 루트 README와 이전 작업 기록의 가이드 경로 및 가이드에서 구현으로 이어지는 상대 링크를 검증했다.
- `frontend/src/{desktop,mobile,shared,web}` 구조는 문서와 코드를 구분하기 쉽다. 다만 `mobile`에는 Capacitor 설정과 Android Gradle 및 iOS Xcode 프로젝트가 있고, `shared`에는 별도 패키지와 기존 `src`가 있다.
- 폴더를 일괄 이동하면 `index.html`의 웹 진입점, Electron main/preload 경로, Capacitor의 Android/iOS 경로 및 네이티브 프로젝트의 상대 의존 경로, TypeScript 별칭·범위, ESLint 경계 규칙, 검증 스크립트의 경로를 함께 검토해야 한다.

## Decisions

- 현재 플랫폼 디렉터리를 유지하는 편을 권장한다. 이미 `frontend/docs`가 문서를 모으고 있어 `src` 한 층을 추가하는 이득이 작다. 구조를 재편할 때에는 플랫폼 경계와 소스 배치 기준을 먼저 정하는 편이 적절하다.

## Pending

- 없음.

## Issues

- 없음.

## Change Log

- 2026-12-06 — 작업 시작
- 2026-12-06 — 가이드 이동, 링크 검증 및 소스 구조 검토 완료
