# Current Task

## Goal

- Process the items listed in `todo.md`.

## Plan

- [x] Read `todo.md`, current `working.md`, lint config, and worktree state.
- [x] Handle documentation and onboarding TODO items.
- [x] Handle lint/generated-folder TODO items.
- [x] Inspect feature and platform TODO items, then implement safe scoped fixes.
- [x] Run one verification pass and record results.
- [x] Update `todo.md` checkboxes according to completed work.

## Progress

- Current `todo.md` has documentation, lint quality, feature behavior, platform support, and structure cleanup items.
- `eslint.config.ts` currently ignores `dist`, `android/**`, and `ios/**`, but not `expo-app/dist`.
- Expanded `ARCHITECTURE.md` with data flow, module lifecycle, save formats, platform matrix, build asset notes, feature registry loading, and structure cleanup decisions.
- Renamed `public/guide/tarck-ball.md` to `public/guide/track-ball.md` and updated feature guides for the current UI flow.
- Added `typescript-eslint`, updated ESLint ignores/config, and verified `npm run lint` exits successfully with warnings only.
- Added `npm run test:data` for PoseData, TrackBallData, TrackBatData, and CVValData storage smoke coverage.
- Added processing error messages and common cancellation flow in `useProcessor`/`Processor`/`VideoProcessorModal`.
- Added a bat analysis tool and aligned `hasEditor` with existing edit modules.
- Added a Pose 3D empty state when pose data is absent.
- Measured model/build assets: `public/external/models` is about 1.0GB with 272 files; `dist` is about 1.0GB after web build.
- Verification passed: `npm run test:data`, `npm run lint`, `npm run build:web`, and sequential `npm run build:electron`.

## Decisions

- Treat `todo.md` as the authoritative task list.
- Avoid large refactors or public API changes while processing TODO items.

## Pending

- None for this TODO processing task.

## Issues

- `npm install -D typescript-eslint` reported existing audit issues: 34 vulnerabilities.
- Vite still reports large chunk warnings because the main application bundle exceeds 500kB.
- Detector cancellation stops the common processing flow between async detector steps; immediate abort inside a model's own `process()` call would require a detector-level abort contract.

## Change Log

- 2026-07-27: Documentation analysis task created.
- 2026-07-27: Updated `README.md` and `todo.md`; recorded lint verification failure.
- 2026-07-27: Electron startup error investigation started.
- 2026-07-27: Fixed Electron updater import/initialization and fullscreen IPC handler; verified Electron dev startup.
- 2026-07-27: Started processing `todo.md`.
- 2026-07-27: Completed `todo.md` implementation, documentation, and verification pass.
- CLI artifact workflow history is in the [feat/cli branch log](branch-feat%252Fcli.md).

### Progress

- 토큰, 공용 입력 컴포넌트, 내비게이션, 패널을 코드로 추적했다. 기본 버튼 텍스트 대비는 약 2.8:1이다. 데이터 직렬화 스모크 테스트와 diff 검사를 통과했다.

### Decisions

- 키보드 조작과 대비를 우선 개선하고, 테마 토큰의 단일화와 공용 컴포넌트 상태 정리를 뒤따르는 작업으로 제안한다.

### Pending

- 실제 화면과 플랫폼별 키보드 탐색은 검증 범위 밖이었다.

### Issues

- TypeScript 테마와 전역 CSS가 색 값을 별도로 관리한다. 공용 Toggle 제목은 클릭 가능한 div다.

### Change Log

- 2026-11-29: 디자인 시스템 코드 평가 완료.

## 개선 TODO 정리 · 2026-11-29

### Plan

- [x] 기존 TODO와 작업 트리 상태를 확인한다.
- [x] 앞선 두 평가의 개선 항목과 완료 기준을 기록한다.
- [x] TODO 문서의 범위와 형식을 검증한다.

### Progress

- `todo.md`에 개선 작업 8개와 각 완료 기준을 기록했다. 체크박스 수와 TODO 문서의 diff를 검증했다.

### Issues

- 작업 시작 전부터 `working.md`에 병합 충돌이 있었다. 기존 충돌은 유지하고 이번 작업 기록을 파일 끝에 추가했다.

## 1순위 TODO 구현 · 2026-11-29

### Plan

- [x] PR 워크플로와 CLI 테스트의 가용성을 확인한다.
- [x] 공용 Toggle의 키보드 조작과 Button의 대비 및 포커스를 개선한다.
- [ ] 변경 사항을 검증하고 완료된 TODO를 표시한다.

### Progress

- PR 검증 워크플로, Toggle 버튼과 접힌 영역의 포커스 차단, Button 기본 텍스트 색과 포커스 표시를 구현했다.

### Decisions

- 현재 main에는 CLI가 없고 feat/cli에 구현과 네 가지 스모크 테스트가 있다. PR 스냅샷에 CLI 소스가 있을 때 테스트를 모두 실행한다.
- 기존 working.md의 병합 충돌과 다른 우선순위의 TODO를 유지한다.

### Verification

- main에서 `npm run test:data`와 `npm run build:web` 통과. Vite의 500kB 청크 경고가 있다.
- feat/cli의 임시 스냅샷에서 데이터 및 네 가지 CLI 스모크 테스트가 모두 통과했다. 로컬 의존성과 모델 자산을 재사용했다. GitHub Actions 원격 실행은 아직 관찰하지 않았다.
- 워크플로 YAML과 테스트 명령을 확인했다. 기본 버튼의 라이트·다크 테마 대비는 기본 6.35:1, 호버 5.24:1이다.

### Pending

- Toggle의 실제 Tab·Enter·Space 조작과 라이트·다크 테마의 버튼 포커스 표시를 브라우저에서 확인한 뒤 해당 TODO를 체크한다.

### Issues

- 브라우저 검증용 로컬 서버의 바인딩이 파일시스템 및 네트워크 제한 아래에서 `EPERM`으로 실패했다. 로컬 HTML과 Chrome 디버깅 파이프로 재시도했으나 `Target.getTargets`가 타임아웃되어 브라우저 검증을 중단했다.
- 전체 diff 검사에서 기존 working.md 충돌 마커가 보고되었다. 나머지 변경 파일의 공백 검사는 통과했다.

### Change Log

- 2026-11-29: 1순위 구현과 스모크 테스트 및 웹 빌드 검증 완료. 브라우저 검증 결과를 기록했다.

## 2순위 TODO 구현 · 2026-11-29

### Plan

- [x] 모델 로딩, 배포 경로, 스타일과 공용 컨트롤을 조사한다.
- [x] 웹 모델 배포를 분리하고 데스크톱의 오프라인 모델 자산을 대조한다. 실제 초기화는 검증 단계에 남긴다.
- [x] CSS 파일의 사용 값을 variables.ts로 옮기고 공용 버튼을 적용한다.
- [ ] 빌드와 로딩을 검증하고 TODO를 갱신한다.

### Progress

- 앱의 CSS 파일과 링크를 제거했다. 전역 스타일, 테마와 포커스 규칙을 variables.ts에 두고 패널과 웹·Electron·모바일 내비게이션을 공용 버튼으로 전환했다.
- 배포 워크플로에서 웹 모델 서버를 설정할 수 있게 했다. 공개 저장소의 기본값은 해당 커밋의 모델 경로다. 별도 주소가 없으면 기존 동작을 유지한다.
- 웹(원격 모델 설정), Electron 렌더러, Capacitor용 모바일 빌드와 데이터 스모크 테스트가 통과했다. 웹 산출물은 1,065,196 KiB에서 40,496 KiB로 줄었다. Electron과 모바일은 전체 모델을 포함한다.

### Verification

- 웹·Electron·모바일 빌드 산출물에 CSS 파일이 없음을 확인했다. 배포 YAML과 git diff 공백 검사를 통과했다.
- 원격 웹 빌드에 MediaPipe WASM과 일반 공개 자산이 남아 있고 모델 가중치는 제외됐다. Electron과 모바일의 전체 모델 디렉터리는 원본과 바이트 단위로 일치했다.
- Chrome에서 웹 번들이 렌더링되고 Tab으로 내비게이션 버튼에 포커스가 이동하며 포커스 윤곽선이 표시되는 것을 확인했다.

### Pending

- 라이트·다크 전환, 웹에서 선택한 모델의 실제 요청과 초기화, Electron·Capacitor에서의 버튼 조작과 오프라인 초기화를 확인한 뒤 2순위 TODO를 완료 처리한다. GitHub Pages의 실제 원격 모델 호스트 응답은 확인하지 못했다.

### Issues

- 첫 브라우저 검증은 설정 모달 탐색 단계에서 타임아웃됐다. 재시도에서는 Chrome 디버깅 포트 연결이 `ECONNREFUSED`로 실패해 브라우저 검증을 중단했다.
- Vite의 기존 대형 청크 경고가 있다.

### Change Log

- 2026-11-29: 2순위 구현, 세 대상 빌드와 산출물 검증 완료. 런타임 검증 항목을 TODO에 남겼다.

## 디자인 시스템 문서와 브랜치별 작업 기록 · 2026-11-29

### Plan

- [x] 2순위 구현과 기존 작업 기록을 확인한다.
- [x] 디자인 시스템 문서를 전용 디렉터리에 정리한다.
- [x] 작업 기록을 브랜치별로 옮기고 운영 규칙을 갱신한다.
- [x] 기록 보존, 브랜치 경로, 문서 링크와 스모크 테스트를 검증한다.

### Progress

- 디자인 시스템 문서를 `docs/design-system/`에 정리하고 README와 아키텍처에 연결했다.
- 기존 루트 작업 기록을 현재 브랜치 파일로 옮겼다. CLI 기록은 `feat/cli`의 기존 문서를 해당 브랜치 파일로 보존했다.
- AGENTS.md에 브랜치별 작업 기록 규칙을 반영하고 경로 조회 명령을 추가했다.

### Decisions

- 각 브랜치가 자기 파일만 갱신한다. 브랜치명은 파일명 충돌을 피하도록 인코딩하고 detached HEAD는 커밋 해시를 사용한다.
- 디자인 시스템 구현 위치는 그대로 두고 문서를 전용 디렉터리로 분리했다.

### Verification

- 기본 브랜치, 슬래시·퍼센트·대문자·한글이 포함된 이름, 긴 이름, detached HEAD의 경로를 확인했다.
- 기존 작업 기록의 보존과 문서 링크를 확인했다. 데이터 스모크 테스트와 diff 검사를 통과했다.

### Change Log

- 2026-11-29 — 디자인 시스템 문서와 브랜치별 작업 기록 구조 정리 완료.

## 3순위 TODO · 2026-11-29

### Plan

- [x] GUI와 CLI 브랜치의 프레임 처리 및 결과 계약을 확인한다.
- [x] 실제 긴 영상의 프레임 메모리를 측정하고 처리 구조를 결정한다.
- [x] 공통 분석 경계와 디자인 시스템의 추가 문서 후보를 정리한다.
- [x] 결과 계약과 변경 사항을 검증하고 TODO를 갱신한다.

### Progress

- GUI 프레임 보유 구조와 feat/cli의 모의 분석 및 결과 파일 계약을 대조했다.
- 실제 영상 변환기로 720p·1080p, 15초·60초(5fps) 입력의 Chrome 합산 RSS를 실측했다. 1080p·60초의 기준선 대비 증가량은 1,618 MiB였다.
- 분석 경계와 측정값을 docs/analysis/frame-processing.md에 기록했다. 디자인 시스템의 추가 문서 후보를 입력, 모달·분석 상태, 패널·데이터 표시 순으로 정리했다.
- TODO에 메모리 측정 완료와 실제 CLI 도입 시 연결할 공통 경계를 기록했다.

### Decisions

- 실제 CLI 분석 도입 시 순차 프레임 공급과 GUI 탐색·편집용 제한 캐시를 분리한다.
- CLI가 현재 모의 프레임·모델만 사용하므로 공통 런타임 연결은 실제 디코더·모델 도입 시 진행한다.

### Verification

- feat/cli 스냅샷에서 CLI 스모크 테스트 4개 및 데이터 스모크 테스트를 통과했다. 현재 GUI 데이터 스모크 테스트와 CLI 결과 파일 세 종류의 GUI 로더 호환 검증도 통과했다.
- 네 실측값의 변환 및 문서 링크, diff 공백을 확인했다.

### Issues

- 첫 메모리 측정에서 페이지 탐색 전에 DOM 노드 ID가 바뀌었다. 로딩 완료를 기다린 뒤 네 조합을 측정했다.
- GUI 호환 테스트의 임시 확인 코드가 공·배트 데이터의 FPS 메서드를 잘못 호출했다. 공통 메타데이터 접근으로 수정해 세 형식을 확인했다.

### Change Log

- 2026-11-29 — 프레임 메모리 실측과 공통 분석 경계 정리 완료.

## CLI 이미지 디렉터리 입력 계획 · 2026-12-04

### Plan

- [x] 작업 디렉터리와 브랜치별 기록을 확인한다.
- [x] CLI 분석, 프레임 캐시, 앱의 디코딩·임포트 경계를 조사한다.
- [x] 구현 전 설계 항목과 리스크를 별도 작업 문서에 기록한다.

### Progress

- CLI 분석은 영상 파일을 순차 디코딩하고 내부 캐시에 RGB 프레임과 `.pts` 타임스탬프를 기록한다. 프론트엔드 브라우저 코어는 `ImageBitmap` 프레임을 보유한다.
- 작업 문서를 수정해 메모리에 프레임 전체를 쌓지 않고 로컬 스토리지에서 순차 소비하며, 프론트엔드 디코딩 결과를 백엔드가 재사용하도록 하는 설계 목표와 검토 항목을 명시했다.

### Decisions

- 현재 요청대로 코드나 옵션 구현 없이 계획만 작성했다.
- 핵심 목표를 메모리 사용량 절감과 프론트엔드·백엔드의 중복 디코딩 방지로 확정했다. 구체적인 저장 계약과 CLI 옵션은 기존 캐시 및 데스크톱 IPC 경계를 조사한 뒤 결정한다.

### Pending

- 공용 프레임 저장 계약, 캐시 수명·정리, 디코딩 산출물 비용 및 CLI와 데스크톱 연결 흐름을 설계한다.
- 상세 계획은 [CLI 이미지 디렉터리 입력 계획](tasks/cli-image-folder-input.md)에 기록했다.

### Issues

- 기존 CLI 내부 캐시는 앱에서 바로 소비할 수 없다. 저장 포맷과 앱-CLI 데이터 전달 경계를 설계해야 하며, 디스크 사용량과 I/O 비용도 비교 대상이다.

### Change Log

- 2026-12-04 — 메모리 절감과 프론트엔드·백엔드 간 중복 디코딩 제거를 중심으로 CLI 프레임 저장 재사용 계획을 정리했다.
