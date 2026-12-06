# 디자인 문서 범위 구분

## Goal

- 저장소 공통 디자인 기준과 프론트엔드 구현 가이드를 구분해 문서 구조와 링크를 정리한다.

## Plan

- [x] 기존 디자인 문서의 범위와 소스 참조를 확인
- [x] 공통 원칙과 프론트엔드 구현 문서를 분류
- [x] 문서를 알맞은 디렉터리에 배치하고 링크를 갱신
- [x] 링크와 문서 색인 검증

## Progress

- `tokens`, `controls`, `workspace`, `accessibility`, `polo`는 React UI 동작·스타일·구현 상태를 기술하므로 프론트엔드 문서로 분류한다.
- 최상위 문서는 여러 구현이 공유할 제품 디자인 원칙과 문서 경계를 설명하도록 한다.
- 최상위와 프론트엔드 색인, 루트 README 및 ARCHITECTURE에서 각 문서 묶음으로 이동할 수 있도록 링크를 갱신했다.
- 두 문서 디렉터리의 상대 링크 검사를 통과했고 `git diff --check`에 오류가 없음을 확인했다.

## Decisions

- `docs/design-system/`에는 저장소 공통 원칙과 디자인 문서의 범위·진입점을 둔다.
- `frontend/docs/design-system/`에는 프론트엔드 토큰, 컨트롤, 작업 공간, 접근성 적용, Polo UI 구현 가이드를 둔다.

## Pending

- 없음

## Issues

- 없음

## Change Log

- 2026-12-06 — 디자인 문서 범위 구분 및 이동 완료
