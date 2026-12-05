# CV-Val 프론트엔드 패키지 이름 정리

## Goal

- 프론트엔드 패키지 이름으로 UI와 렌더러 역할을 드러낸다.

## Plan

- [x] 프론트엔드 디렉터리 및 별칭 사용처 확인
- [x] 디렉터리 이름, 별칭, import, 문서 갱신
- [x] 이전 경로 참조 검색과 대표 빌드·검증

## Progress

- 프론트엔드 패키지를 `frontend/shared/packages/cv-val-ui`로 옮기고 내부 별칭을 `@cv-val-ui`로 변경했다. Vite, Electron, TypeScript, 검증 스크립트, 아키텍처와 디자인 문서 링크를 갱신했다.
- Web 빌드, 데이터 직렬화, 호환 파일 캐시와 오버레이 검증 및 이전 활성 경로 검색을 통과했다.

## Decisions

- 프론트엔드 이름은 cv-val-ui로 한다. 하위 gui와 compat의 역할 구분을 유지한다.

## Pending

- 없음

## Issues

- 없음

## Change Log

- 2026-12-05 — 이름 변경 및 검증 완료
