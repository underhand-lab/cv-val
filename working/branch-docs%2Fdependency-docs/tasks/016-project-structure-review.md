# 프로젝트 구조 개선점 조사

## Goal

- 현재 코드와 설정을 근거로 구조 개선점 10개를 도출한다.

## Plan

- [x] 아키텍처 문서와 빌드·패키지 구성을 대조한다.
- [x] 소유권 경계, 실행 흐름, 검증 구조에서 후보를 확인한다.
- [x] 근거와 우선순위를 정리하고 작업 기록을 갱신한다.

## Progress

| 순서 | 개선안 | 코드 근거 |
| --- | --- | --- |
| 1 | 공유 JS 파이프라인이 사용하는 검증·Wasm 실행 공통부를 백엔드 분석 패키지에 두고 GPU 호스트는 주입한다. | `backend/javascript/models/pipeline/{runner,manifest,wasm-backend}.ts`가 `frontend/shared/shared/models`를 직접 참조한다. |
| 2 | 소유권 정리 후 ESLint에서 런타임별 import 제한을 검사한다. 별칭과 상대 경로 모두 적용한다. | `ARCHITECTURE.md`의 계층 규칙에 대응하는 import 제한이 `eslint.config.ts`에 없다. |
| 3 | PR에서 CLI와 별도로 프론트엔드 타입 검사 및 Web 빌드, Desktop 번들 진입점 검증을 실행한다. | `.github/workflows/verify-pr.yml`의 `npm test`는 직렬화와 CLI 실행·패키징을 검사한다. |
| 4 | `useAppLogic`에서 영상 세션 수명, 파일 복원·저장, 분석 실행을 나눠 취소 및 정리 책임을 명시한다. | `frontend/shared/apps/workspace/hooks/useAppLogic.ts` 한 곳에서 세 흐름과 UI 상태를 관리한다. |
| 5 | 브라우저 분석 런타임의 진입점과 모델 관리 UI의 진입점을 분리한다. | `frontend/shared/apps/models`에 모델 관리 패널과 브라우저 코어, 워커, OPFS 캐시가 함께 있다. |
| 6 | `.cvval`의 헤더·섹션 경계 검사 규칙을 공유하고 파일·Blob I/O 어댑터는 각 플랫폼에 둔다. | Desktop `compat/container.ts`와 브라우저 `compat/analysis-file-converters.ts`에서 섹션과 파이프라인 크기를 각각 검사한다. |
| 7 | Electron preload와 main이 공통 IPC 채널 및 인자·반환 타입을 사용하도록 정리한다. | `frontend/desktop/electron/preload.ts`와 `models/ipc.ts`에 동일 채널 문자열이 있고 호환 저장 브리지는 `unknown[]`를 사용한다. |
| 8 | TypeScript, Vite, Electron Vite가 참조하는 별칭 매핑의 원본을 하나로 관리한다. | `tsconfig.json`, `vite.config.ts`, `electron.vite.config.ts`에 같은 경로가 각각 선언된다. |
| 9 | Desktop 패키징에 필요한 산출물을 명시하고 별도 Vite 빌드의 소비처를 확인해 중복 단계를 줄인다. | `package.json`의 Desktop 빌드는 Vite와 Electron Vite를 연달아 실행하며 패키징 목록은 `out/`을 사용한다. |
| 10 | 레거시 페이지의 보존 목적과 제거 조건을 기록하고, 현행 라우트에서 사용하지 않는 페이지의 보관 위치를 정리한다. | `frontend/shared/src/App.tsx`는 `AppPage`를 사용하며 `src/_legacy`는 문서상 참조용이면서 ESLint 제외 경로다. |

## Decisions

- 의존 방향과 PR 검증 범위를 먼저 개선할 후보로 판단했다.
- 제안은 현재 소스와 설정의 정적 조사에 근거한다.

## Pending

- 없음.

## Issues

- 빌드·런타임 검증은 구조 조사 범위에 포함하지 않았다.

## Change Log

- 2026-12-05 — 조사 및 작업 기록 완료
