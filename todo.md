# CV-Val 개선 TODO

프로젝트 구조와 디자인 시스템 점검에서 나온 작업을 정리한다. 각 항목 아래에 완료 기준을 적었다.

## 1순위 · PR 검증과 기본 UI 접근성

- [x] PR에서 데이터 및 CLI 스모크 테스트를 실행한다.
  - PR 검증 작업에서 `npm ci` 후 `test:data`, `test:cli`, `test:cli:analyze`, `test:cli:models`, `test:cli:options`를 실행한다. 테스트가 실패하면 검증 작업도 실패한다.
- [ ] 공용 `Toggle`의 키보드 조작을 지원한다.
  - 제목을 버튼으로 구현한다. Tab으로 접근하고 Enter와 Space로 열고 닫을 수 있으며 `aria-expanded`가 펼침 상태와 일치한다. 구현을 반영했으며 브라우저 키보드 검증이 남았다.
- [ ] 공용 `Button`의 텍스트 대비를 개선한다.
  - 라이트·다크 테마의 기본 및 호버 상태에서 일반 크기 텍스트 대비를 4.5:1 이상으로 맞춘다. 키보드 포커스가 눈에 띄게 표시되는지 확인한다. 라이트·다크 테마의 기본 대비는 6.35:1, 호버 대비는 5.24:1이며 브라우저 포커스 검증이 남았다.

## 2순위 · 모델 배포와 디자인 시스템 정리

- [ ] 웹과 데스크톱의 모델 배포 정책을 정리한다.
  - 웹에서 선택한 모델을 필요할 때 내려받을 수 있도록 하고, 데스크톱은 합의한 오프라인 지원 범위에 맞춰 모델을 포함한다. 원격 주소가 설정된 웹 빌드는 약 1.02 GiB에서 39.5 MiB로 줄었다. Electron·모바일의 로컬 모델 파일 일치는 확인했고, 실제 모델 초기화 검증이 남았다.
- [ ] 테마 토큰을 한곳에서 관리한다.
  - TypeScript 테마와 전역 CSS의 중복 색상 정의를 정리한다. 반복되는 글자 크기, 여백, 모서리, 그림자를 공통 토큰으로 옮기고 전역 CSS 파일 제거와 세 빌드의 CSS 파일 미생성을 확인했다. 화면에서 테마 전환을 검증하는 작업이 남았다.
- [ ] 반복되는 화면 컨트롤에 공용 버튼을 적용한다.
  - 일반 버튼과 아이콘 버튼의 기본·포커스·비활성 상태를 정의하고, 패널 설정과 내비게이션의 반복 구현부터 적용한다. 웹에서 Tab 포커스 표시를 확인했다. 세 플랫폼의 테마 전환 및 전체 버튼 조작 검증이 남았다.

## 3순위 · 분석 흐름과 프레임 메모리

- [ ] 실제 CLI 영상 분석 도입 시 GUI와 CLI의 공통 분석 경계를 정리한다.
  - 프레임 공급과 모델 실행은 플랫폼별 어댑터가 담당하고, 분석 순서와 결과 계약은 공통으로 사용한다. 공통 경계를 [분석 흐름 문서](docs/analysis/frame-processing.md)에 정리하고 CLI 계약과 GUI 로더 호환성을 검증했다. 실제 CLI 디코더·모델 도입 시 공통 경계를 코드로 연결한다.
- [x] 긴 영상의 프레임 메모리 사용량을 측정한다.
  - [실측 결과](docs/analysis/frame-processing.md#메모리-측정--2026-11-29)를 바탕으로 분석용 순차 처리와 탐색·편집용 제한 캐시를 분리하기로 결정했다.

## CLI Implementation TODO

### Goal

- `plan.md`의 CLI 지원 계획을 기반으로 실제 구현을 진행한다.
- 1차 구현은 데이터 파일 중심 CLI(`inspect`, `validate`, `export`)와 AI 친화 JSON 출력 계약을 안정화하는 데 집중한다.

### References

- 상세 설계: `plan.md`
- 구현 순서: `plan.md`의 `Suggested Milestones`

### M1: 데이터 파일 중심 CLI

- [x] CLI 디렉터리 구조를 만든다.
  - `@packages/cv-val/cli/index.ts`
  - `@packages/cv-val/cli/commands/`
  - `@packages/cv-val/cli/schema/`
  - `@packages/cv-val/cli/adapters/`
- [x] CLI option parser를 구현한다.
  - `inspect`
  - `validate`
  - `export`
  - `--json`
  - `--quiet`
  - `--verbose`
  - `--config`
  - `--cwd`
  - `--help`
  - `--version`
- [x] 공통 JSON 출력 계약을 구현한다.
  - success object
  - error object
  - warning list
  - durationMs
  - stdout/stderr 분리
- [x] config loader를 구현한다.
  - `cv-val.config.json`
  - `.cv-valrc.json`
  - CLI 인자 > env > explicit config > discovered config > defaults 우선순위
- [x] `inspect` 명령을 구현한다.
  - `.cvval`
  - `.cvp`
  - `.cvbl`
  - `.cvbt`
- [x] `validate` 명령을 구현한다.
  - header 검증
  - payload size 검증
  - analysis type 검증
  - warning/error 구분
- [x] `export` 명령을 구현한다.
  - JSON export
  - CSV export
  - frame별 split은 2차 옵션으로 둔다.
- [x] `package.json`에 CLI 관련 스크립트를 추가한다.
  - `cli`
  - `build:cli`
  - `test:cli`
  - `test:cli:options`

### M1.5: cv-val 패키지 구조 분리

- [x] `@packages/cv-val`의 목표 디렉터리 구조를 확정한다.
  - `core/`: 실제 분석, 순수 데이터 모델, detector 계약, serializer 계약을 담당한다.
  - `cli/`: CLI 환경의 명령어 입력, Node adapter, 파일 입출력, JSON 출력 계약을 담당한다.
  - `gui/`: GUI 환경의 분석 시각화, React hook/component/module을 담당한다.
  - `gui/browser/`: 브라우저 엔진 기반 데이터 처리(`Blob`, `File`, `ImageBitmap`, `canvas`, MediaBunny adapter)를 담당한다.
- [x] 의존 방향 규칙을 문서화한다.
  - `core`는 `cli`와 `gui`를 import하지 않는다.
  - `core`는 React, DOM, Electron API를 직접 사용하지 않는다.
  - `cli`는 `core`를 사용할 수 있지만 `gui`를 import하지 않는다.
  - `gui`는 `core`를 사용할 수 있지만 `cli`를 import하지 않는다.
- [x] 현재 파일을 목표 구조 기준으로 분류한다.
  - `data/`, `detector/` 중 순수 타입/계약은 `core/` 후보로 분류한다.
  - `component/`, `hooks/`, `modules/`, `types/analysis-module.ts`는 `gui/` 후보로 분류한다.
  - `Blob`, `File`, `ImageBitmap`, `document`, MediaBunny 사용 파일은 `gui/browser/` 또는 adapter 후보로 분류한다.
  - 현재 `cli/`는 유지하되 M2 adapter와 겹치는 책임을 정리한다.
- [x] import alias와 공개 import 경로 정책을 정한다.
  - `@cv-val/core/*`
  - `@cv-val/cli/*`
  - `@cv-val/gui/*`
  - 기존 import 경로의 호환 shim 필요 여부를 결정한다.
- [x] 1차 이동 범위를 작게 정한다.
  - 코드 동작 변경 없이 GUI 전용 파일 이동부터 시작한다.
  - core 순수화는 브라우저 API 제거가 필요한 파일을 별도 작업으로 분리한다.
  - 대규모 이동 전 `npm run lint`, `npm run test:data`, `npm run test:cli` 기준을 유지한다.
- [x] 구조 변경 후 검증 계획을 정한다.
  - `npm run lint`
  - `npm run test:data`
  - `npm run test:cli:options`
  - `npm run test:cli`
  - `npm run build:cli`

### M2: Node Adapter와 모델 경로

- [x] `CliInputAdapter`를 구현한다.
- [x] `AnalysisStorageAdapter`를 구현한다.
- [x] `ProgressReporter`/`Logger`를 구현한다.
- [x] `ModelResolver`를 구현한다.
  - `--model-root`
  - `CV_VAL_MODEL_ROOT`
  - config `defaults.modelRoot`
  - `public/external/models`
- [x] `cv-val models` 명령을 구현한다.
- [x] 모델 누락 오류 코드를 구현한다.
  - `MODEL_ROOT_NOT_FOUND`
  - `MODEL_NOT_FOUND`
  - `MODEL_ASSET_MISSING`
  - `MODEL_RUNTIME_MISSING`

### M3: 단일 영상 분석

- [x] `FrameSourceAdapter` interface를 정의한다.
- [x] mock frame source 기반 테스트 runner를 구현한다.
- [x] `DetectorFactory`를 구현한다.
- [x] `CoreAnalysisRunner`를 구현한다.
- [x] `analyze` 명령을 구현한다.
  - `pose`
  - `ball`
  - `bat`
- [x] 실제 Node 영상 디코더 후보를 조사하고 의존성 도입 여부를 결정한다.

### M4: 배치 분석

- [ ] `batch` 명령을 구현한다.
- [ ] `--input-dir`와 `--glob` 입력을 처리한다.
- [ ] `--output-dir` 출력 구조를 구현한다.
- [ ] `--on-existing` 정책을 구현한다.
  - `overwrite`
  - `skip`
  - `fail`
- [ ] batch summary JSON을 구현한다.
- [ ] 부분 실패/전체 실패 종료 코드를 검증한다.

### M5: 테스트, 문서, 릴리스 준비

- [x] `scripts/verify-cli-options.mjs`를 추가한다.
- [x] `scripts/verify-cli-contract.mjs`를 추가한다.
- [x] `scripts/verify-cli-models.mjs`를 추가한다.
- [x] README에 CLI 사용 섹션을 추가한다.
- [x] JSON success/error 예시를 README에 추가한다.
- [x] 지원 detector/model 목록을 README에 추가한다.
- [x] CLI 제한 사항을 README에 추가한다.
- [x] 릴리스 노트용 CLI breaking change 정책을 문서화한다.

### Verification

- [x] `npm run test:data`
- [x] `npm run test:cli:options`
- [x] `npm run test:cli`
- [x] `npm run test:cli:analyze`
- [x] `npm run test:cli:models`
- [x] `npm run lint`
- [x] `npm run build:cli`
