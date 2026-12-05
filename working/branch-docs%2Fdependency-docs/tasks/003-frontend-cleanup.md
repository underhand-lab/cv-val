# 미사용 프론트엔드 코드 제거와 공유 코드 소유권 확인

## Goal

- 점검에서 제시한 삭제 후보를 제거하고 frontend/shared의 실제 소유권을 확인한다.

## Plan

- [x] 삭제 후보의 참조와 관련 문서 확인
- [x] 후보 제거와 가이드 정리
- [x] 공유 코드의 역참조 분류 및 대표 검증

## Progress

- 참조를 확인한 뒤 `useGRFVisualize.ts`, `useSkeletonVisualize.ts`, `custom/Content.tsx`, `apps/models/adapter.ts`를 제거했다. 분석 엔진 가이드의 등록 절차를 현재 v3 패키지 경로로 갱신했다.
- 남은 추적 대상 TypeScript/JavaScript 200개 중 백엔드 JS에서 직접 참조하는 파일은 15개이며, 간접 참조를 포함해 25개다. 현재 Desktop 워커 진입점 두 개에서는 간접 참조를 포함해 20개다. 계산에는 타입 전용 참조도 포함한다.
- 공동 소유권 검토 대상은 `shared/models`의 매니페스트 검증 및 Wasm 코어, `video-core.ts`의 세션 계약, 구형 YOLO 검출기 일부다. `src`, 제품 화면과 기능 UI, 분석 UI 및 패널 패키지는 여러 플랫폼의 공용 프론트엔드다. 브라우저 영상 처리 및 워커 어댑터도 프론트엔드 실행 경로에 필요하다.
- 삭제 파일의 잔여 참조 검색, 원격 모델 자산 설정을 사용한 로컬 Web 빌드, `git diff --check`가 통과했다.

## Decisions

- 삭제 후보만 제거한다. 공유 코드의 위치 변경은 점검 범위에 포함하지 않는다.

## Pending

- 없음

## Issues

- 실행 환경 검증은 로컬 Web 빌드 범위로 수행했다.

## Change Log

- 2026-12-05 — 작업 시작 및 완료
