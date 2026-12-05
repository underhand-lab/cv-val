# 프론트엔드 잔존 코드 점검

## Goal

- 프론트엔드에 남은 미사용 코드와 백엔드 소유권 후보를 식별한다.

## Plan

- [x] 플랫폼별 진입점과 참조 범위 확인
- [x] 미도달 모듈과 백엔드 역참조 조사
- [x] 예외와 후보를 검증하고 결과 기록

## Progress

- Web·Mobile의 공용 React 진입점, Electron main/preload, Desktop JS 워커를 기준으로 추적 중인 TypeScript/JavaScript 파일의 모듈 도달성을 검사했다. 동적 import, 워커 URL, 경로 별칭을 반영하고 검증 스크립트 및 패키지 진입점을 따로 확인했다.
- 삭제 검토 후보는 `useGRFVisualize.ts`, `useSkeletonVisualize.ts`, `ui-brick/react-web/custom/Content.tsx`다. 활성 GRF 및 스켈레톤 그리기는 각각 `useGRFFrame.ts`, `usePoseFrame.ts`에 있다.
- `apps/models/adapter.ts`의 `createModelDetector`는 앱 진입점에서 사용하지 않지만 `docs/model-packages/analysis-engines.md`가 참조한다. 연결된 구형 detector는 모듈마다 레거시 페이지 또는 백엔드 참조가 달라 묶어서 삭제할 수 없다.
- `native-model-analysis.ts`는 `verify-native-analysis.mjs`에서 사용하며 `wasm-detector.ts` 및 브라우저 Wasm 워커 경로는 `verify-wasm-platforms.mjs`가 사용한다. `panel-layout`의 index와 Vite 설정은 독립 패키지 진입점이다. `_legacy` 6개 파일은 아키텍처 문서에 보존 대상으로 명시되어 있다.
- 소유권 조정 후보는 Electron 디렉터리의 `models/store.ts` 및 `catalog-download.ts`, 공유 모델 검증 및 Wasm 코어 일부다. Desktop JS 워커의 모델 저장·다운로드와 공유 v3 runner가 이 코드에 역으로 의존한다. 브라우저 환경의 Wasm 호스트와 워커 어댑터는 별도로 판단한다.

## Decisions

- 점검 범위는 추적 중인 코드이며 제품 코드는 수정하지 않는다.

## Pending

- 없음

## Issues

- 정적 참조를 점검했으며 빌드와 런타임 실행은 수행하지 않았다.

## Change Log

- 2026-12-05 — 작업 시작 및 완료
