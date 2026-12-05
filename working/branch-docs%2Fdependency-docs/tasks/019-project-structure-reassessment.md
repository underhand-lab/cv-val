# 현재 프로젝트 구조 개선점 재점검

## Goal

- 현재 코드와 작업 이력을 대조해 프로젝트 구조 개선점을 최대 10개 정리한다.

## Plan

- [x] 이전 조사와 후속 변경을 대조한다.
- [x] 현재 설정, 디렉터리, 코드의 의존 관계에서 개선 근거를 확인한다.
- [x] 개선점을 우선순위로 정리하고 작업 기록을 갱신한다.

## Progress

| 순서 | 개선안 | 근거 |
| --- | --- | --- |
| 1 | Node 공용 모델 저장·다운로드·ZIP 코드를 백엔드 Node 어댑터로 이동하고 Electron에서는 IPC를 연결한다. | JS 워커와 CLI 어댑터가 `frontend/desktop/electron/models/{store,catalog-download,package-source}.ts`에 역으로 의존한다. |
| 2 | 모듈 이동 후 의존 규칙을 CLI·호환 계층과 브라우저 방향으로 확장한다. 런타임별 타입 검사에서 Node와 DOM 라이브러리도 구분한다. | `lint:boundaries`는 models/core/detectors만 대상이며 루트 `tsconfig.json`은 DOM과 Node 타입을 함께 허용한다. |
| 3 | Rust와 JS가 같은 v3 허용·거부 사례 및 결과를 비교하는 검증을 PR에 연결한다. | `backend/contracts/fixtures`에는 공 모델 매니페스트·결과와 Wasm 파일이 있고 `manifest.rs`와 `pipeline/manifest.ts`는 독립 구현이다. PR은 이들을 같은 계약 입력으로 대조하지 않는다. |
| 4 | Desktop 실행 검증에서 번들·워커·네이티브 서비스를 연결해 세션 시작과 종료를 확인한다. | PR의 `build:electron:bundle`은 제품 빌드의 네이티브 및 JS 워커 단계를 함께 검증하지 않는다. |
| 5 | 모델 관리 UI에서 브라우저 분석 런타임 파일의 소유권을 분리한다. | `browser-analysis/browser-core.ts`로 진입점을 옮긴 뒤에도 프레임 저장·표시 순서·파이프라인 코드는 `apps/models`에 있다. |
| 6 | 영상·분석 IPC의 채널과 인자·응답 타입을 공통 계약에 포함한다. | 모델·호환 파일 IPC는 상수를 공유하지만 `preload.ts`, `video-sessions.ts`, `analysis.ts`는 개별 채널 문자열을 사용한다. |
| 7 | Web·Mobile·Electron의 산출물 경로를 분리하고 Capacitor와 CI 업로드를 함께 갱신한다. | Web과 Mobile의 Vite 빌드 및 Electron 패키저 출력이 모두 `dist`를 사용한다. |
| 8 | 앱에서 panel-layout의 공개 진입점을 사용하고 패키지 빌드와 내보내기 매핑을 별도로 검증한다. | 패키지 매니페스트는 `dist`의 JS·타입·CSS를 내보내며 `AppPage.tsx`는 내부 컴포넌트 경로에서 타입을 가져온다. |

## Decisions

- 의존 방향과 JS·Rust 계약 차이의 검출을 우선했다.
- 코드와 설정만 정적으로 조사했다.

## Pending

- 없음.

## Issues

- 작업 시작 시 `temp.md`에 기존 변경이 있었다.
- 런타임 동작은 이번 조사에서 재검증하지 않았다.

## Change Log

- 2026-12-05 — 현재 브랜치 재점검 및 개선점 8개 기록 완료
