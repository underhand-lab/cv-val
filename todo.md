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

- [x] CLI와 GUI의 공통 분석 경계를 정리한다.
  - 플랫폼별 프레임 공급과 공용 v3 실행 경계를 [분석 흐름 문서](docs/analysis/frame-processing.md)에 정리했다.
- [x] 긴 영상의 프레임 메모리 사용량을 측정한다.
  - [실측 결과](docs/analysis/frame-processing.md#이전-전체-배열-디코더의-메모리-측정--2026-11-29)를 바탕으로 분석용 순차 처리와 탐색·편집용 제한 캐시를 분리하기로 결정했다.

## CLI Implementation TODO

### Goal

- `plan.md`의 CLI 지원 계획을 기반으로 실제 구현을 진행한다.
- 1차 구현은 데이터 파일 중심 CLI(`inspect`, `validate`, `export`)와 AI 친화 JSON 출력 계약을 안정화하는 데 집중한다.

### References

- 상세 설계: `plan.md`
- 구현 순서: `plan.md`의 `Suggested Milestones`

### M1: 데이터 파일 중심 CLI

- [x] CLI 디렉터리 구조를 만든다.
  - `backend/javascript/packages/cv-val/cli/index.ts`
  - `backend/javascript/packages/cv-val/cli/commands`
  - `backend/javascript/packages/cv-val/cli/schema`
  - `backend/javascript/packages/cv-val/cli/adapters`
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

- [x] `backend/javascript/packages/cv-val`과 `frontend/shared/packages/cv-val`의 목표 디렉터리 구조를 확정한다.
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
  - `@backend/cv-val/core/*`
  - `@backend/cv-val/cli/*`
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

## 분석 백엔드 전환 인수인계

기준: `refactor/architecture` 브랜치의 현재 작업 트리. 기존 변경 사항이 다수 미커밋 상태이므로 다른 대화에서 작업할 때 삭제하거나 되돌리지 않는다. 상세 이력은 [브랜치 작업 기록](working/branch-refactor%252Farchitecture/README.md), 기존 계획은 [전환 계획](working/branch-refactor%252Farchitecture/tasks/045-webgl-rust-cli.md)을 참고한다. 아래는 현재 코드와 최근 작업을 기준으로 한 상태이며, 이전 기록의 완료 표시가 전체 전환 완료를 뜻하지는 않는다.

### 목표와 제약

- 데스크톱은 Rust 네이티브 공용 코어와 독립 CLI를 사용하고 Electron은 GUI와 플랫폼 연결을 담당한다. 모델 설치·교체·선택과 분석도 코어에서 처리한다.
- 웹·모바일은 공통 인터페이스를 따르는 JavaScript 백엔드를 사용한다. Rust 코어를 웹용 Wasm으로 빌드하는 계획은 아니다. Android는 후순위다.
- 모델은 v3 패키지만 지원한다. 전처리·후처리 및 모델별 엔진은 패키지에 포함하고, 코어는 공통 ABI로 패키지 Wasm을 실행한다. 네이티브에서는 패키지 Wasm을 Wasmtime/Cranelift로 JIT 실행한다. 모델별 변환을 코어에 다시 넣거나 네이티브 모델 바이너리를 패키지에 추가하지 않는다.
- GitHub Pages는 COOP/COEP 및 SharedArrayBuffer를 기본 전제로 삼지 않는다. 웹 ONNX는 WebGL을 우선 시도하고 실패하면 WASM으로 폴백한다.

### 지금까지 한 작업

- v3 기본 패키지의 공·배트 전처리와 자세 관측 변환을 패키지 Wasm으로 옮기고 웹·Rust 코어의 모델별 변환을 제거했다. Rust 서비스에 공통 Wasm 백엔드와 ONNX 파이프라인을 연결했다. 기존 `builtin`·`wasm-pose` 단계로 만든 v3 사용자 패키지는 새 단계로 갱신해야 한다.
- Electron에 Rust 분석 서비스 선택 경로와 서비스·ONNX Runtime 빌드/패키징을 추가했다. 서비스와 런타임이 없으면 기존 Node 경로로 폴백한다. 영상 디코딩과 모델 관리는 아직 기존 Node 경로를 사용하므로 독립 Rust CLI 전환은 끝나지 않았다.
- 웹 워커에 WebGL 우선 시도와 실패 시 부분 결과를 버리고 처음부터 WASM으로 재시작하는 경로를 추가했다. 실제 브라우저에서의 제공자 선택과 재시작은 아직 검증되지 않았다.
- 모델 패키지와 프레임 순서 관련 수정 및 GUI 타임라인 제거 등도 작업 트리에 포함되어 있다. 기존 TODO 항목과 변경 사항을 유지한다.

### 남은 작업

1. [x] **현재 상태와 계약 확인:** 미커밋 변경과 기존 1~5단계 계획을 확인하고, CLI 명령·JSON·종료 코드, Electron 이벤트, v3 패키지 및 프레임 순서 계약의 미구현 범위를 확정한다. 기존 사용자 패키지의 호환성 및 갱신 방법을 문서화한다.
2. [x] **웹 실행 완성:** 대표 기본 모델의 WebGL 호환성과 제공자, 초기화·추론 실패 및 실제 컨텍스트 손실 시 WASM 재시작과 취소를 로컬 브라우저에서 확인한다. 하위 경로, CORS·해시, 워커와 Wasm 로딩은 로컬 환경에서 검증한다.
3. [x] **독립 Rust CLI 완성:** 모델 설치·교체·제거·선택과 기존 CLI 계약, 결과 저장 및 취소를 네이티브 코어로 옮긴다. Node CLI나 시스템 ffmpeg/ffprobe 없이 프레임을 순서대로 공급하는 네이티브 디코딩을 연결하고, 세션 재사용·패키지 교체 시 캐시 무효화를 확인한다.
4. [x] **Electron 네이티브 연결:** 모델 관리, 영상 처리와 분석을 네이티브 코어에 연결하고 macOS 개발 환경에서 핵심 실행을 확인한다.
5. [x] **최종 핵심 경로 통합 확인:** macOS에서 대표 웹·Rust CLI·Electron 경로의 기본 모델 및 사용자 v3 패키지 분석이 실행되는지 기존 검증 근거를 취합하고 결과와 제한을 기록한다. 모델 전수 확인 및 GPU·CPU 성능 비교는 개발 단계 범위에서 제외한다.

계약별 현재 구현과 미구현 범위는 [백엔드 계약 점검](docs/analysis/backend-contract-audit.md), 기존 사용자 패키지 갱신은 [패키지 안내](docs/model-packages/README.md#기존-v3-사용자-패키지-갱신)를 참고한다.

배포 전 확인할 2·3단계 항목은 [배포 전 점검 목록](pre-release.md)에 모은다.

### 확인된 검증과 남은 오류

- 이전 시점에 CLI 분석 테스트, Rust ONNX·패키지·서비스 테스트, 웹 및 Electron 빌드가 통과했다. 이후 변경이 있으므로 현재 작업 트리 전체의 통합 통과를 의미하지 않는다.
- macOS ARM64의 단일 영상 앞 5프레임과 YOLO11n 공 모델 비교에서 동일 RGB 캐시 기준 Node 분석 1440ms, Rust 407ms였다. 디코딩 653ms는 별도이며 단일 측정이다. Pose Lite의 실제 프레임 하나에서 JS와 Rust 모두 관절 33개, 비교 좌표 최대 차이 0px이었다. 다른 모델·기기·추적 정확도로 일반화할 수 없다.
- `scripts/verify-web-pipeline.mjs`의 브라우저 검증은 서버 권한 문제와 Chrome 응답 전 종료로 완료하지 못했다. 이후 테스트 설정을 수정했지만 재실행하지 않았다. `npx tsc --noEmit --pretty false`도 오류가 있어 해결 및 재검증이 필요하다. 로컬 영상과 `out/` 산출물은 공유되는 검증 자산으로 가정하지 않는다.
- 최종 핵심 경로는 기존 macOS 검증 결과를 재사용했다. 웹에서 YOLO11n과 Pose Lite의 실제 분석·재열기, Rust CLI에서 WebM 공·자세 및 사용자 v3 다중 대상 분석, Electron에서 모델 설치·영상 열기·네이티브 분석 IPC가 통과했다. 프레임 시각·순서와 결과 저장 경로도 해당 작업 기록에서 확인했다. 이 근거를 재실행하지 않았다.
- 기본 모델 13종 전수, 실제 경기 정확도, GPU 가속과 CPU 폴백의 비교, FPS·메모리 측정은 남은 1단계 오류가 아니라 배포 전 품질·성능 확인 항목으로 분류해 [배포 전 점검 목록](pre-release.md)에 기록했다. iOS/Android 실기 및 원격 배포 환경 검증은 수행하지 않는다.
- 작업은 `AGENTS.md` 6번의 의존성·영향 범위 중심 원칙을 따랐다. 이미 통과한 핵심 경로를 중복 실행하지 않았다.
