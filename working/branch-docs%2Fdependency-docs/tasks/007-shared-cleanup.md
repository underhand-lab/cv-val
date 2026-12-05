# 공유 프론트엔드 정리

## Goal

- 최근 분석 코드 이동 후 남은 미사용 코드와 경로를 정리하고 디렉터리별 역할을 문서화한다.

## Plan

- [x] 현재 진입점과 패키지·검증 경로를 기준으로 사용처 확인
- [x] 확인된 미사용 코드와 이전 경로 정리
- [x] 구조 문서 갱신과 대표 검증

## Progress

- 남은 `apps/features/app`의 화면 상태, 재생·분석 흐름, 작업 공간 컨트롤을 `apps/workspace`로 이동했다. 참조와 아키텍처 문서를 갱신했다.
- 분석 코드 이동 때 생긴 깊은 호환 패키지 상대 경로를 `@cv-val/compat` 별칭으로 통일했다. 단일 사용처의 컴포넌트 재내보내기, 호출처가 사라진 엔진 팩토리 타입과 초기 React 로고를 제거했다.
- Web 빌드, `node scripts/verify-compat-cache.mjs`, 이전 경로 검색과 `git diff --check`를 통과했다.

## Decisions

- `apps/pages`는 화면 진입점, `apps/workspace`는 작업 공간 조립과 상태 관리에 사용한다. 정리 범위는 현재 소스와 문서이며 독립 패키지 산출물과 레거시 참조는 보존한다.

## Pending

- 없음

## Issues

- 없음

## Change Log

- 2026-12-05 — 정리 및 검증 완료
