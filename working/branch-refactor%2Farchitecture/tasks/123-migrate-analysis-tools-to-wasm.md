# 기존 분석 도구를 Wasm 플러그인으로 이전

## Goal

- 현재 JS `IAnalysisTool` 계산기 7종을 Wasm 플러그인으로 이전한다: pose angle, angle velocity, joint velocity, joint height, GRF, ball speed/angle, bat bbox series.
- `pose`, `ball`, `bat`은 결과 target ID다. 이 이름만으로 공통 필드 구조를 가정하지 않는다. 각 모델 패키지는 target ID와 별개로 자신의 schema ID·JSON Schema 정의·해시를 선언할 수 있다.
- 대체 계산과 지원 실행/표시/파일 경로가 검증된 뒤 해당 계산기 구현과 등록을 제거한다. pose/ball/bat 도메인 데이터, 추적 오버레이, 후보 선택, 편집기 및 Pose 3D 표시 기능은 보존한다.

## 저장소 / 작업 규칙

- 저장소 루트: `/Users/easyh/Documents/GitHub/underland-lab/cv-val`
- 현재 working 디렉터리: `working/branch-refactor%2Farchitecture` (`node scripts/working-path.mjs`로 확인)
- 이 문서가 작업 계획·진행 로그다. 단계 완료 시 체크박스와 Progress/Change Log를 갱신하고, current.md의 다음 행동을 동기화한다.
- 작업 전후 다른 변경을 덮어쓰지 않는다. 저장소에 다른 요청에서 온 변경이 많이 있으므로 이 작업 관련 파일만 수정한다. 사용자 요청 없이 commit/push하지 않는다.

## 현재 코드 흐름

1. 모델 패키지 manifest의 `targets`는 target ID, label, schema ID, schema file을 선언한다. 현재 내장 모델의 예시는 pose=`pose.joints.v2`, ball=`ball.bbox.v2`, bat=`bat.bbox.v1`이다. 이 ID는 해당 패키지들의 현재 출력일 뿐 target 이름에 고정된 보편 스키마가 아니다.
2. JS pipeline은 `backend/javascript/models/pipeline/result.ts:readTargetSchemas`에서 schema를 읽고 `validatePipelineResult`로 프레임 결과를 검증한다. Rust는 `backend/rust/native/src/schema.rs:target_schemas`와 `result.rs`가 대응한다. 기본 target 이름에 schema를 고정하던 검증은 제거된 상태다. 동일 schema ID를 재사용하면서 JSON Schema 정의가 다르면 해시 충돌로 거부한다.
3. 데스크톱 native 실행은 `frontend/desktop/electron/analysis.ts` → `NativeAnalysis` → Rust CLI 상주 `service.rs::analyze`로 이어진다. Rust service는 모델 pipeline 실행 후 설치된 플러그인 중 manifest의 target/schema 조건이 맞는 플러그인을 실행하고 `analysisTools`에 결과를 넣는다.
4. 플러그인 runtime/ABI는 `backend/rust/native/src/plugin_runtime.rs`에 구현되어 있다. Wasmtime은 import 없는 Wasm, `memory`, `cvval_plugin_alloc(i32)->i32`, `cvval_plugin_run(i32,i32)->i64`를 요구한다. 선택적 init에는 `pluginId` JSON을 넘긴다. 플러그인 입력은 PipelineResult 전체 JSON이며 출력은 JSON object다. 설치 폴더/ZIP은 `plugin_store.rs`와 `plugin_contract.rs`가 검증한다.
5. Wasm 플러그인이 열별 `values` 배열과 frame metadata를 직접 반환하고 host가 결과 object를 `CVValData.setPluginResults` 및 PipelineResult에 저장한다. `analysis-series-adapter.ts`는 반환 배열을 Graph/Table용 표시 모델로 감싼다.
6. pipeline의 overlay adapter는 `frontend/shared/apps/features/app/pipeline-overlays.ts`다. 현재는 type이 pose이면 `joints` 내부에 특정 필드가 있다고 가정하고 `PoseData`로 옮기며, ball/bat이면 각 item의 x/y/width/height/confidence를 bbox로 변환한다. 따라서 custom schema가 다른 구조면 이 adapter가 잘못된 해석을 할 수 있다.
7. 브라우저 영상 분석 경로는 `frontend/shared/apps/models/browser-pipeline.ts`, `useProcessor.ts`, JS worker로 이어지고, Rust Wasmtime plugin runner를 호출하지 않는다. native 데스크톱은 별도 Rust 경로를 쓴다. 웹에서 기존 도구를 제거하기 전 웹용 Wasm host 또는 동등한 실행 경로가 필요하다.
8. 현재 기본 플러그인 auto-bundle/install은 없다. `plugins.rs::select`는 지정 store에서 설치된 플러그인만 실행한다. desktop은 `WasmPluginsModal`에서 관리한다. 배포 기본 제공 및 새 분석 자동 실행을 연결해야 한다.

## 기존 계산의 동작 기준 (대체 전 정확한 확인 필요)

아래는 기존 구현에서 읽은 기준이다. 이상해 보이는 동작도 별도 사용자 승인 없이 의미를 바꾸지 말고 먼저 parity 테스트/결정에 표시한다.

- **pose angle** (`frontend/shared/apps/features/pose/tool/angle.ts`): 출력키 11개 `R_ELBOW`, `L_ELBOW`, `R_SHOULDER`, `L_SHOULDER`, `R_KNEE`, `L_KNEE`, `R_WRIST`, `L_WRIST`, `SHOULDER`, `PELVIS`, `TWIST`. 관절 각도는 world 3D 벡터의 내적/acos 결과 degree. `SHOULDER`/`PELVIS`는 XZ 평면 방향각, twist는 두 각 차이를 [-180,180)로 wrap. 프레임의 필요한 joint 누락이면 null.
- **joint velocity** (`.../pose/tool/velocity.ts`): 12개 shoulder/elbow/wrist/hip/knee/ankle 좌우. 인접 landmarks3d 사이 Euclidean 거리 × 100. 시간/FPS로 나누지 않는다(현재 구현 동작). 이전/현재 frame pose가 없으면 null.
- **angle velocity** (`.../pose/tool/angle-velocity.ts`): angle 결과의 인접 절대 차이, degree/frame. 첫 frame null. 현재 구현은 중간 angle이 null이면 `push`를 건너뛰어 배열 frame index가 밀리는 버그가 있으므로, parity 기준으로 유지할지 올바른 frame alignment로 수정할지 계약 단계에서 결정하고 기록한다.
- **joint height** (`.../pose/tool/height.ts`): 위의 12개 joint의 world Y × 100. pose/joint가 없으면 null. 명칭은 height지만 world 좌표의 축/단위 의미를 실제 패키지 문서에서 확인한다.
- **GRF** (`.../pose/tool/grf.ts`): segment mass ratio와 CoM 보간으로 전체 COM 계산, y축 2차 차분을 `dt=1/fps`로 가속도로 변환, window 5 low-pass 평균, 기본 체중 70 kg 및 g=9.81로 total GRF 계산. ankles로 좌/우 비율 추정(ankle 누락 시 50:50). 옵션 userWeightKg가 존재한다. 실제 코드의 null/프레임 길이와 부호, 사용하지 않는 heightThreshold를 검토하고 동일 동작을 명시한다.
- **ball speed/angle** (`frontend/shared/apps/features/track-ball/video-tool/{analysis,velocity}.ts`): 인접 선택 bbox의 좌상단 이동량에 bbox 크기 변화 절반을 더해 중심 이동을 구한다. 거리 pixel × (실제 지름 0.074m / 현재 bbox width) × FPS → km/h. angle은 `-atan2(dy, abs(dx))` degree. FPS 기본값 30. bbox는 top-left + width/height 형식.
- **bat analysis** (`frontend/shared/apps/features/track-bat/video-tool/analysis.ts`): 계산은 detector/사용자 선택 bat의 x/y/width/height/confidence를 프레임별 series로 반환하는 pass-through다. bat 탐지·bbox·편집 자체는 계산기와 별개라 삭제하면 안 된다.

## 계약/아키텍처 주의점

- 현재 plugin manifest `PluginInput.targets`는 `BTreeMap<String,String>`이라 target ID별 정확히 하나의 schema ID만 선언한다. `plugins.rs::select`도 schema ID exact match다. 모델별 custom schema를 기본 지원하려면 plugin이 허용하는 schema variants를 선언하거나, 입력 정규화/adaptation 계약을 별도로 설계해야 한다. 단순히 `pose`/`ball` 이름만 보고 값을 읽으면 안 된다.
- 하나의 plugin ID는 store에서 한 설치본만 유지한다(`plugin_store::install`은 동일 ID 이전 버전을 교체). 그러므로 모델별 manifest/schema plugin을 동일 ID로 여러 개 설치하는 설계는 현재 store와 맞지 않는다.
- `docs/analysis/wasm-plugin-contract.md`는 과거 초안 문구와 코드가 어긋난다. 예시 `input.targets`가 배열이지만 실제 Rust 계약은 map이고, 문서 머리말은 계약을 “제안”이라고 한다. 실제 ABI, 기본 plugin 동작 및 schema variant 설계가 정해지면 코드에 맞춰 문서를 갱신한다.
- 현재 작업 트리에는 `scripts/model-packages/analysis-plugin.h` 및 `analysis-plugin-json.c`가 있으나, JSON helper 일부만 있는 미완성 스캐폴딩이다. plugin ABI export, PipelineResult parser, 계산기, output writer, 빌드/manifest 생성기가 없다. 먼저 파일을 읽고 이어서 쓸지 대체할지 판단한다. 이미 작성된 스캐폴딩을 완성품으로 가정하지 않는다.
- 사용자 요청 범위는 기존 분석 계산기 이전이다. Rust 의존성 추가/교체는 AGENTS 정책상 사용자 승인 없이는 하지 않는다. 기존 C/Emscripten toolchain과 package script로 가능한 빌드 방안을 우선 조사한다.

## 계획 및 완료 조건

- [x] **1. 현황·계약 조사:** 7개 계산기, pipeline/plugin/UI/file 경로를 추적했다. 기본 target 이름에 schema를 고정하던 JS/Rust 검증을 제거했다. (단, custom schema를 overlay와 plugin이 실제 지원하는 것은 미완료)
- [x] **2. 입력 schema 및 계산 계약 확정:**
  - 모델 manifest/result schema 예시를 전부 조사한다. target 이름에서 필드를 추측하지 않는다.
  - plugin manifest의 exact schema 한계와 같은 ID 단일 설치 한계를 해결할 입력 호환 계약을 설계한다.
  - 각 7개 계산의 출력 key/label/unit, frameIndex/timestamp/null 규칙, 공식과 옵션을 표로 문서화한다.
  - angleVelocity null-frame indexing bug, velocity의 시간 정규화, GRF의 dt/사용자 체중 단위를 포함해 기존 동작과 의도된 수정 후보를 분리한다. 임의 변경하지 않는다.
  - 완료 조건: 커스텀 schema를 잘못 해석하지 않는 조건과 plugin selection test cases를 문서에 확정.
  - 2026-12-03 완료: 아래 Decisions와 “2단계 계산 계약 및 선택 테스트”에서 schema variants, ID, 계산 key/unit/frame 규칙 및 parity 예외를 확정했다.
- [x] **3. 플러그인 계산 구현 및 패키지 생성:**
  - Rust `wasm32-unknown-unknown` crate와 `scripts/build-analysis-plugins.mjs`로 하나의 freestanding module을 빌드하고, plugin init ID별 계산을 담은 7개 manifest/module package를 생성한다.
  - ABI input은 target schema metadata를 ID allowlist와 대조하고, 각 frame의 `status/items`, frameIndex/timestampUs를 읽는다. 출력은 입력 frame 수/순서에 맞춘다.
  - output은 `cvval.analysis-series.v1` shape로 `label`, aggregate `unit`, key별 `units`, `labels`, `frames[{frameIndex,timestampUs}]`, 열별 `values:{key:[number|null]}`를 제공한다. Rust crate `src/series.rs`가 시계열 배열을 만들어 Wasm 반환값에 직접 포함하고 `analysis-series-adapter.ts`는 표시 모델로 감싼다.
  - GRF 체중은 init options `userWeightKg`(kg), 기본 70kg으로 전달한다. FPS도 init options `fps`로 전달하며 기본 30이다. Rust host에 options 전달 진입점을 추가했다. UI 설정 연결은 4/5단계 범위다.
  - 완료 조건: 최소 fixture에서 plugin runtime이 실제 Wasm을 실행하고 각 계산 결과가 기존 기준값과 허용 오차 내 일치. 미검출/null도 검증.
  - 완료 (2026-12-03): 7 ID를 실제 Wasmtime으로 실행해 frame 정렬/null 및 angle, velocity, height, GRF(userWeightKg), ball speed, bat bbox 기준값을 확인했다. plugin crate 단위 테스트 4개와 runtime parity fixture 1개 통과.
  - 초기 진행 기록: Rust manifest 입력 schema를 단일 ID에서 허용 ID 배열로 확장하고 compatible selection을 allowlist로 바꾼 뒤 계산 module/package 구현으로 이어갔다.
- [x] **4. 실행·배포 기본 연결 (2026-12-03, 현재 OS macOS 한정 검토):**
  - 기본 plugin bundle 위치, dev/package 경로, electron-builder `extraResources`, store 최초 설치/업데이트/무결성 검사를 정한다.
  - Rust CLI/service는 이미 설치 plugin 자동 선택 기능이 있으므로 기본 bundle을 설치하는 책임을 연결한다. desktop renderer에서 분석 실행할 때 package의 실제 schema와 호환되는 plugin이 선택되는지 확인한다.
  - web/browser pipeline에도 wasm plugin execution을 연결한다. 기존 web pipeline은 Rust Wasmtime을 호출하지 않으므로 worker 기반 Wasm host가 필요할 수 있다. 외부 Rust dependency 변경은 금지되어 있으므로 현재 WASM execution tech와 호환성/지원 제약을 먼저 조사한다.
  - mobile 지원 여부는 현재 사용자 요구에서 확장하지 않는다. 제거 코드가 mobile/공유 앱 빌드에 영향이 있으면 기능을 깨지 않게 할지 범위를 문서화한다.
  - 완료 조건: 데스크톱과 웹에서 각 분석 완료 뒤 기본 plugin 결과가 `CVValData.getPluginResults()`와 저장 PipelineResult `analysisTools`에 들어온다. 실패/취소는 부분 결과를 저장하지 않는다.

  완료 내용:
  - 기본 bundle은 저장소 `public/external/plugins/{id}`에 유지한다. 웹 build 및 Electron renderer는 공개 자산 복사로 사용하고, Electron package는 `resources/plugins`에 `extraResources`로 별도 포함한다.
  - Electron은 첫 native 분석 전에 `sync-default-plugins`를 실행해 비어 있는 기본 플러그인을 plugin store에 설치한다. 설치는 plugin store의 manifest/module hash 검증을 거친다. store 조회/선택도 무결성을 확인한다. 업데이트는 이전 자동 설치 버전 marker와 현재 버전이 일치하는 경우에만 교체하고, 같은 ID의 사용자 관리 플러그인은 덮어쓰지 않는다.
  - Native service는 입력 cache의 유효 FPS를 `fps` option으로 전달하고 기본 체중 70kg도 전달한다. 브라우저는 분석 timestamp 간격에서 FPS를 계산한다.
  - Browser pipeline 결과 검증 뒤 별도 worker에서 호환 schema의 built-in Wasm을 실행하고 module SHA-256을 검증한다. 완료된 모든 결과만 `PipelineResult.analysisTools`로 반환하며 실패/취소는 결과 반환을 중단한다. 기존 UI hook은 이 필드를 `CVValData.setPluginResults`에 전달한다.
  - Desktop service plugin runner는 한 플러그인이라도 실패/취소하면 해당 실행의 부분 `analysisTools`를 비운다.
  - macOS arm64 검증: Rust CLI `cargo check --offline`, 웹 build, `vite build --mode desktop`, `electron-vite build --mode desktop` 성공. 웹 및 Electron renderer 산출물에 각 7개 plugin manifest/module(14 files)이 포함됨. 전체 `npm run build:electron`은 `onnxruntime-node`를 npm registry에서 받는 단계에서 네트워크 DNS `ENOTFOUND`로 중단되어 package 최종 빌드는 확인하지 못했다. `npx tsc --noEmit`은 이번 변경 파일 오류 없이 기존 저장소 오류로 실패했다.
  - 타 OS는 검토하거나 검증하지 않았다. mobile 지원 범위는 확장하지 않았다.

  진행 계획 (macOS 현재 OS 한정 검토):
  - [x] 기본 bundle 위치와 설치/무결성 정책을 정하고 Electron packaged resources에 포함한다.
  - [x] macOS 데스크톱 서비스 시작 전에 기본 플러그인을 설치하고 분석 실행 시 FPS 옵션을 전달한다.
  - [x] 브라우저 worker에서 번들 Wasm을 무결성 검사 후 실행하고 성공 결과만 PipelineResult에 반영한다.
  - [x] 변경 경로의 핵심 빌드/테스트를 macOS에서 확인하고 작업 색인과 진행 상태를 동기화한다.
- [ ] **5. UI, schema-aware overlay, 기존 파일 호환:**
- Graph/Table UI 모듈의 2차 분석 plugin series 표시, locale/display labels, units, frame navigation을 확인한다.
  - GRF 화살표 렌더러 `pose/hooks/useGRFFrame.ts`는 현재 `getAnalysisTool('pose','grf')`에 결합. 새 `grf` plugin의 frame values를 읽도록 변경하되 show/scale 설정과 기존 위치·방향 표시를 보존한다.
  - `pipeline-overlays.ts`는 현재 pose `joints/world/x/y`와 ball/bat bbox 필드를 강제 해석한다. schemaId 또는 명시 adapter가 알려진 형식일 때만 `PoseData`/bbox domain overlay로 변환한다. 알 수 없는 custom schema 결과는 generic result로 보존하고 조용히 합성 데이터로 바꾸지 않는다.
  - `.cvp`, `.cvbl`, `.cvbt` converter가 `FeatureRegistry.tools`를 주입한다. 새 버전 파일은 계산 결과를 저장하고 재열기 후 Graph/Table/GRF가 재계산 없이 읽게 한다. 예전 파일 처리 방식(저장 결과 있으면 표시, 없으면 데이터 기반 plugin 가능 여부 확인/재분석 안내 등)을 구현 확인 후 정한다.
  - 완료 조건: 새 pipeline 결과 저장-재열기와 기존 세 포맷 열기/오류 처리가 확인됨.
- [ ] **6. 계산기/등록 제거 및 검증 마감:**
  - 새 경로가 대체한 뒤 `frontend/shared/apps/features/pose/tool/*`, `track-ball/video-tool/analysis.ts`, `track-bat/video-tool/analysis.ts`의 계산 전용 구현을 삭제한다.
  - `FeatureRegistry`의 `tools` 설정과 pose tool import/export를 제거하고, `pipeline-overlays.ts` 및 legacy converters의 `addAnalysisTools` 주입을 정리한다.
  - `PoseData`/`TrackBallData`/`TrackBatData`의 IAnalysisTool 조회·캐시는 다른 용도 참조(`rg` 조사) 없을 때만 제거한다. domain data 및 editor 기능은 보존한다.
  - 관련 locale label을 새 plugin labels로 연결하거나 중복 계산기 항목만 정리한다. `grf-video`는 UI video module 이름이므로 계산 plugin id `grf`와 혼동해 삭제하지 않는다.
  - 완료 조건: 1차 pose/ball/bat overlay, tracking/editor, Graph/Table, GRF 모두 실행되고 7개 옛 계산기 참조가 검색되지 않는다. 핵심 web/desktop 빌드 및 Wasm plugin runtime fixture 검증을 수행하고 문서/색인을 갱신한다.

## 현재 Progress / 검증 근거

- `analysis-series-adapter.ts`, GraphModule/TableModule 연결 및 contract 문서 series 예시는 이미 변경되어 있다. Wasm이 열별 series 배열을 직접 반환하며 UI adapter는 legacy 도구 결과 호환 및 표시 모델 변환만 담당한다.
- pose output bridge가 screen z/world xyz/visibility를 JSON에 내보내도록 변경했고 ball mapper가 bbox 크기를 출력하도록 변경했다. 생성 package schema/manifest와 바이너리 무결성 metadata도 작업 트리에 변경되어 있다.
- `pipeline-overlays.ts`는 현재 표준 pose/ball/bat 패키지 shape를 domain data로 변환한다. arbitrary custom schema 안전 지원은 아직 아니다.
- JS/Rust fixed builtin schema check 제거 후 `cargo check --manifest-path backend/rust/native/Cargo.toml --offline` 성공. 해당 변경 대상 `git diff --check` 성공.
- 앞선 시점에 `npm run build:web`와 Rust targeted tests (`mapper`, `package`, `schema`, `wasm_package`) 성공 로그가 있었으나, 그 뒤 추가된 작업을 포함하는 전체 최종 검증은 아니다. 필요한 최소 검증을 관련 단계 완료 후 수행한다.
- `scripts/build-analysis-plugins.mjs`가 재현 가능한 빌드와 7개 package manifest/module 생성을 수행한다. module은 package별 ID로 복사되어 `public/external/plugins/`에 있다. 기본 install/startup 연결은 4단계다.
- parity 검증에서 angle, joint velocity, joint height, GRF, ball speed, bat bbox 결과를 기존 계산 기준값과 비교했다. `angleVelocity`의 frame 정렬 오류를 수정해 입력 길이/인덱스를 유지한다. 기존 JS 계산기는 아직 제거하지 않았다.
- 기존 C helper 스캐폴딩은 미완성 상태 그대로 보존하고 Rust plugin 구현이 사용된다. plugin host는 Rust cdylib의 bounded function table 1개(최대 1024 elements)를 허용한다.

## 수정할 가능성이 큰 파일

- 계약/runtime: `backend/rust/native/src/plugin_contract.rs`, `plugin_runtime.rs`, `plugin_store.rs`, `backend/rust/native/src/bin/cvval_cli/plugins.rs`, service/plugin IPC.
- 파이프라인/스키마/adapter: `backend/javascript/models/pipeline/result.ts`, `backend/rust/native/src/schema.rs`, `frontend/shared/apps/features/app/pipeline-overlays.ts`.
- 기존 등록과 계산: `frontend/shared/apps/FeatureRegistry.ts`, `frontend/shared/apps/features/pose/tool/`, `frontend/shared/apps/features/track-ball/video-tool/analysis.ts`, `frontend/shared/apps/features/track-bat/video-tool/analysis.ts`.
- 결과/UI: `frontend/shared/packages/cv-val/gui/modules/analysis-series-adapter.ts`, GraphModule, TableModule, `frontend/shared/apps/features/pose/hooks/useGRFFrame.ts`.
- 실행/배포: `frontend/desktop/electron/analysis.ts`, `native-analysis.ts`, Rust CLI/service, `package.json` electron-builder resources, plugins modal/API.
- 패키지 소스/빌드: `scripts/model-packages/analysis-plugin*`, `public/external/plugins/` (최종 bundle 구조는 설계 단계에서 확정).
- 작업 기록/설명: `docs/analysis/wasm-plugin-contract.md`, `docs/video-analysis-architecture.md`, 현재 branch `current.md` 및 본 문서.

## Decisions

- Target ID와 schema 계약은 서로 다르다. 같은 `pose`라도 패키지별 schema가 달라질 수 있고 plugin이 요구하는 형식과 일치할 때만 실행한다.
- 동일 schema ID는 동일한 JSON Schema 정의를 뜻한다. 다른 정의를 같은 ID 아래 허용하지 않는다.
- 기존 계산의 프레임 정렬, 단위, null 의미를 기준으로 parity를 확인한다. 버그 수정/물리 단위 변경은 별도 결정으로 남긴다.
- 결과 렌더링은 Wasm 출력만 소비하고 UI 모듈 내부에서 기존 계산식을 복제하지 않는다.
- UI 시각화 구성 요소는 제품의 명칭에 맞춰 “UI 모듈”이라 부른다. 2차 분석 plugin은 필요한 시계열화와 열별 배열 직렬화를 Wasm 반환값에 포함한다. CVValData/Graph/Table 의존이 있는 `analysis-series-adapter.ts`는 프런트엔드 bundle에 두고 반환 배열을 표시 모델로 감싼다.
- 검증 완료 전 기존 계산기를 제거하지 않는다. 제거 범위는 계산 전용 코드/등록/주입이며 도메인 기능은 보존한다.
- AGENTS.md Rust dependency policy를 따른다. 새 Rust dependency 추가·교체가 필요하면 구현 중단하고 그 필요성과 대안을 이 작업 기록에 설명한다.
- 입력 schema 호환은 `input.targets`를 `targetId -> string[] schemaId` map으로 확장하는 안을 채택한다. 각 배열은 명시적으로 지원하는 schema ID의 allowlist이며, schema ID가 같아도 정의 hash가 다르면 결과 구성 단계에서 거부된다. 계산기는 허용된 각 schema ID의 필드 경로·좌표 의미를 별도 profile로 읽고, profile이 없는 ID는 추측 변환하지 않는다. plugin output schema는 계산 결과 포맷을 의미하므로 입력 schema variant와 독립이다.
- 계산기별 plugin ID는 계산 종류로 고정하고 모델 package ID/schema ID에서 파생하지 않는다 (`pose-angle`, `pose-angle-velocity`, `pose-joint-velocity`, `pose-joint-height`, `pose-grf`, `ball-speed-angle`, `bat-bbox-series`). store가 plugin ID당 하나의 설치본을 유지하므로 모든 호환 입력 profile을 하나의 plugin manifest/module에 포함한다. 별도 모델별 plugin 설치본은 만들지 않는다.
- 하나의 빌드된 module을 일곱 manifest로 복사하고 ABI init의 `pluginId`로 계산을 선택한다. 현재 각 manifest는 조사한 v3 schema ID 한 종류만 allowlist한다. 체중/FPS 설정은 ABI init options로 전달하고 기본은 70kg/30fps이며, service/UI에서 실제 옵션을 공급하는 연결은 후속 실행 단계다.
- 선택은 plugin manifest가 요구하는 모든 target이 존재하고 실제 schema ID가 해당 target의 allowlist에 포함될 때만 compatible이다. `requiresLabels`는 기존 ABI와의 호환을 위해 유지하며 target key와 동일해야 한다. 모르는 target/schema, 빠진 target, variant 외 schema는 해당 plugin을 자동 실행 집합에서 제외하고 명시 `--plugin`이면 사전 오류로 처리한다. target 이름으로 필드를 추론하지 않는다.

## Issues / 미결정

- 기본 plugin sync는 store/plugin API와 동일 ID를 공유한다. 사용자 설치분은 버전 marker가 자동 관리 상태를 입증할 때만 기본 bundle 업데이트 대상이 된다.
- 레거시 `.cvp/.cvbl/.cvbt` 파일은 저장 시 계산 결과 포함 여부를 조사하고 결과가 없는 예전 파일의 동작 결정 필요.
- GRF userWeightKg UI/옵션을 기존 video tool 설정과 어떻게 연결할지 결정 필요.
- browser와 Electron에서 기본 plugin host 및 bundle 배포/설치 경로를 연결했다. packaged Electron full build의 network 의존 검증은 보류했다.
- 사용자 편집으로 바뀐 ball/bat 선택값을 pipeline plugin 입력에 반영하는 경로는 실행/UI 연결 단계에서 확인한다.

## 다음 세션의 첫 작업

1. `node scripts/working-path.mjs`로 branch 작업 디렉터리를 확인하고 이 작업 문서를 읽는다.
2. 다른 작업자의 기존 변경을 보존한다. `git status --short`로 시작 상태를 기록하고 이 문서의 “현재 Progress” 이후 새 수정만 이 작업 범위로 한다.
3. 5단계 Graph/Table/GRF 표시, schema-aware overlay, 기존 저장 파일 호환을 확인한다. 기존 계산기 삭제는 저장/표시 parity 확인 전 진행하지 않는다.

## 2단계 계산 계약 및 선택 테스트

### 배포 모델 schema 조사

현재 v3 manifest와 `assets/result.json`을 모두 조사했다. `mediapipe-pose-lite/full/heavy`는 `pose -> pose.joints.v2`를 사용하며 각 joint에 normalized `x/y/z`, world xyz, visibility를 제공한다. `yolo11{n,s,m,l,x}-ball`은 `ball -> ball.bbox.v2`, `yolo11{n,s,m,l,x}-bat`은 `bat -> bat.bbox.v1`을 사용하고 x/y/width/height/confidence bbox를 제공한다. 각 family 내 정의는 동일하다. 하지만 target ID는 구조를 뜻하지 않으며 미래/custom package에 동일하다고 가정하지 않는다. frame 계약은 0부터 연속 증가하는 `frameIndex`, 비감소 `timestampUs`, target별 `detected` + items 또는 `not_detected`/`unprocessed` + 빈 items다.

### 공통 출력 series 규칙

각 plugin은 `schemaId: cvval.analysis-series.v1`, 기존 plugin name key, label 및 명시 unit을 반환한다. `frames`는 입력 pipeline의 각 원소에 대해 정확히 하나씩 생성하며 같은 순서의 `frameIndex`와 `timestampUs`를 복사한다. 계산 불가/미검출/필수 관절 누락은 해당 value를 `null`로 두고 frame 자체를 생략하거나 압축하지 않는다. 시간 기반 산식에서만 timestamp 차이를 사용한다. FPS를 요구하는 legacy ball/GRF 산식은 옵션 `fps` 또는 입력 metadata가 명시되지 않은 경우 legacy 기본 30으로 계산한다. 분석 옵션은 Wasm init/run의 제한된 JSON options에 전달하고 입력 결과 데이터와 분리한다.

| 계산 / plugin ID | 값 key와 기존 label | unit | frame/null 및 산식 계약 |
|---|---|---|---|
| pose angle / `pose-angle` | `R_ELBOW`, `L_ELBOW`, `R_SHOULDER`, `L_SHOULDER`, `R_KNEE`, `L_KNEE`, `R_WRIST`, `L_WRIST`, `SHOULDER`, `PELVIS`, `TWIST` | `degree` | 3D segment 벡터의 acos 내적각. SH/Pelvis는 어깨/골반 좌우점 벡터를 XZ로 투영한 방향각, Twist는 차이를 [-180,180) wrap. 필요한 joint 미존재/null. |
| angle velocity / `pose-angle-velocity` | pose angle과 같은 11개 key/label | `degree/frame` | 첫 입력 frame은 null, 이후 인접 원본 frame angle의 절대 차. null 사이를 건너뛰거나 frame 수를 줄이지 않고 현재 구현의 길이 불일치를 수정한다. 이는 의도적 계약 수정으로 기록; angle wrap 보정은 하지 않는다. |
| joint velocity / `pose-joint-velocity` | 좌우 shoulder/elbow/wrist/hip/knee/ankle 12개 joint 이름 | `legacy-scaled-world-unit/frame` (값은 거리 × 100) | 첫 frame pose가 있으면 기존 구현대로 자기 프레임과의 차이 0. 이후 이전/현재 pose/joint 누락은 null. 기존은 인접 frame 좌표 거리 ×100이며 FPS/timestamp로 나누지 않음. 초당 속도로 바꾸는 것은 후속 별도 변경으로 미룸. |
| joint height / `pose-joint-height` | 동일 12개 joint | `legacy-scaled-world-unit` (world Y ×100) | joint world Y ×100. pose/joint 누락은 null. 배포 pose schema의 `world.y`를 쓴다. 높이축/축 방향 의미는 schema 설명에 명시되어야 하며 좌표의 부호를 임의 교정하지 않는다. |
| GRF / `pose-grf` | `Total_GRF_N`, `Left_GRF_N`, `Right_GRF_N`; 기존 영문/국문 labels 보존 | `N` | 질량비/CoM 보간, Y축 후진 2차 차분, dt=1/fps, null 제외 centered window-5 평균, `weightKg*(9.81+a)`. 기본 70kg; 새 옵션명 `userWeightKg`(kg). 원 가속도 첫 2개는 null이나 centered filter가 미래의 유효값을 사용해 가장자리도 채울 수 있음. window에 유효 가속도가 없거나 해당 frame CoM이 없으면 세 값 모두 null. ankle 누락 시 50:50; 둘 다 있으면 현재 ankle span 기반 좌우 비율 유지. 기존 `heightThreshold`는 사용되지 않으므로 계약에서 제거한다. |
| ball speed/angle / `ball-speed-angle` | `speed`, `angle`; labels는 기존 `속도(km/h)`, `각도(도)` 우선 보존 | 각각 `km/h`, `degree` | 선택 bbox 중심의 인접 이동; 중심 변화량은 좌상단 차 + 크기 차이 절반. speed는 pixel 이동 × (공 지름 0.074m / 현재 bbox width) × fps ×3.6, fps 기본 30. angle은 `-atan2(dy, abs(dx))`. 첫 frame/연속 두 선택 bbox 중 하나 없음/현재 width 0은 null. |
| bat bbox series / `bat-bbox-series` | `x`, `y`, `width`, `height`, `confidence` | 좌표/크기 `pixel`, confidence 무차원 | 선택된 bat의 pass-through; 각 입력 frame 유지. 선택 객체가 없거나 값이 없으면 필드별 null. 계산·스무딩을 추가하지 않는다. |

### parity로 유지/수정할 항목

- 계약 버그 수정: angleVelocity는 기존 구현에서 유효한 인접쌍만 push하여 중간 null 뒤 배열이 짧아진다. 새 series는 입력 frame 정렬을 지키고 gap 및 첫 frame에 null을 둔다.
- parity 유지: joint velocity는 이름과 달리 초당 속도가 아니며 ×100 좌표 거리/frame이다. 별도 버전/요청 없이는 dt로 나누지 않는다. joint height는 `world.y ×100` 그대로다.
- parity 유지: GRF는 FPS에 의존하는 2차 차분, window 5의 centered 평균(경계는 가능한 표본만 평균하며 미래 acceleration으로 첫 프레임도 값이 생길 수 있음), 70kg 기본, 9.81, 현재 좌우 비율 및 ankle 부재 시 50:50이다. 기존 계산의 `heightThreshold`는 선언만 되고 결과에 쓰이지 않아 제거한다. 체중 단위는 kg임을 명확히 한다.
- parity 유지: ball speed는 bbox width로 scale하고 현재 frame width를 쓰며, angle은 수평 이동 부호를 절댓값으로 접는다. 검출 결과에서 최대 신뢰도/첫 item을 선택하는 정책은 기존 TrackBallData 선택 정책과 일치시킨다(입력 pipeline의 item 순서를 임의 재정렬하지 않음).
- bat은 선택 결과 pass-through로만 이전하며 tracking/선택/editing은 유지한다.

### Plugin selection acceptance cases

1. `pose -> ["pose.joints.v2"]` plugin + 실제 pose.joints.v2 결과: 선택됨.
2. 같은 `pose` target이지만 `pose.custom.v1`이며 allowlist에 없음: 자동 선택 안 됨; 명시 실행은 오류.
3. `ball -> ["ball.bbox.v2"]` 결과: ball plugin은 선택되며 pose plugin은 요구 target 누락으로 제외.
4. manifest에 `pose`와 `ball` 모두 요구: 둘 다 존재하고 양쪽 schema가 허용될 때만 선택.
5. 필수 target이 없거나 schema ID가 다름: 제외/명시 실행 오류.
6. 동일 schema ID를 다른 JSON Schema definition hash와 재사용: pipeline 결과 validation 단계에서 거부; plugin 선택까지 전달하지 않음.
7. manifest가 복수 schema variant를 선언: 실제 schema ID가 배열에 포함된 경우 선택; 설치된 단일 plugin ID/module이 여러 패키지 family를 처리.
8. `requiresLabels`와 `input.targets` key가 다름, 배열 비어 있음, schema ID 중복/빈 문자열: manifest 검증 오류.

## Change Log

- 2026-12-03 — 7개 기존 분석 도구를 Wasm으로 이전하고 검증 후 기존 계산기를 제거하는 작업 시작.
- 2026-12-03 — pose/ball 출력 데이터 손실을 확인해 생성 결과 경계와 현재 패키지 schema 예시를 복구.
- 2026-12-03 — 기본 target 이름과 패키지별 schema 계약을 분리하고 고정 schema 검증을 제거.
- 2026-12-03 — 다른 대화에서 바로 이어서 수행할 수 있게 코드 흐름, 알고리즘 계약, blockers, 파일 범위, 단계별 완료 기준과 시작 절차를 작성.
- 2026-12-03 — 3단계 시작: plugin manifest schema allowlist를 복수 ID로 확장하고 선택 계약 테스트 및 문서를 갱신.
- 2026-12-03 — 3단계 완료: Rust freestanding Wasm 계산기 7종, 재현 가능한 빌드/manifest 생성, plugin init options, Wasmtime parity fixture를 구현하고 검증.
- 2026-12-03 — 4단계 완료 (macOS arm64 한정): built-in bundle sync/install/update 정책, Electron extraResources 및 분석 전 sync, native FPS 옵션, 브라우저 Wasm worker와 결과 저장 연결. 웹/desktop renderer 및 Rust CLI 검증 성공; 전체 Electron 패키지 빌드는 npm registry DNS 제한으로 확인하지 못함.
- 2026-12-03 — 제품 용어를 “UI 모듈”로 통일하고 `plugin-analysis-series.ts`를 `analysis-series-adapter.ts`로 이름 변경. `series.rs`에서 열별 time-series arrays를 직렬화하고 Wasm ABI가 직접 반환하도록 변경; host는 이를 `analysisTools` 및 저장 PipelineResult에 보존하며 UI adapter는 결과 배열을 표시 모델로 감싼다. plugin crate unit tests 4개, Wasmtime 7-plugin integration, web build 통과.
- 2026-12-03 — 웹 플러그인 관리 모달의 안내 문구를 수정해 built-in Wasm 플러그인은 browser에서 실행되고 사용자 플러그인 설치/제거만 desktop native service가 필요함을 구분했다.
