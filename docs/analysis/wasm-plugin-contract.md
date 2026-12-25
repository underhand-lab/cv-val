# Wasm 2차 분석 플러그인 계약 초안

이 문서는 CVVal의 2차 분석 플러그인 구조와 CLI·상주 서비스 연동을 제안한다. 현재 `IAnalysisTool`은 JavaScript 객체에 직접 연결되므로, 이 문서의 Wasm 계약은 구현 전환을 완료한 현재 계약이 아니다. 기존 `CVValData`에서 플러그인별 결과를 이름 키로 조회하는 흐름은 유지한다.

## 실행 모델

- 플러그인은 1차 분석 결과를 입력으로 받아 하나의 JSON 객체를 반환한다.
- 호스트는 반환 객체 전체를 `CVValData`의 분석 도구 결과 딕셔너리에 플러그인 ID(현재 도구의 `name`)를 키로 저장한다.
- 플러그인은 `CVValData`, UI 객체, 파일 시스템, 네트워크에 직접 접근하지 않는다. 입력 데이터와 명시적으로 허용된 옵션만 받는다.
- 1차 분석이 정상 완료되고 결과가 확정된 뒤 선택된 플러그인을 실행한다. 플러그인 실패는 기본 정책에서 해당 플러그인 결과만 실패시키며 1차 결과를 무효화하지 않는다.
- UI 모듈(Graph, Table, 영상 오버레이)은 이 딕셔너리에서 ID로 결과 객체를 읽는다. 플러그인은 UI를 포함하지 않는다.

## 패키지 형식

설치 입력은 ZIP 또는 디렉터리이며 루트에 `plugin.json`, `plugin.wasm`을 둔다. 설치기는 경로 탈출, 중복 파일, 크기, 선언된 SHA-256, ID 중복 및 ABI 호환성을 검증한다. 설치와 제거는 분석 패키지 저장소와 별도 플러그인 저장소에서 관리한다.

기본 분석 plugins는 `scripts/model-packages/analysis-plugins/` Rust crate에서 빌드한다. `wasm32-unknown-unknown` target이 설치된 환경에서 `node scripts/build-analysis-plugins.mjs`를 실행하면 Wasm을 빌드하고 7개 plugin directory를 `public/external/plugins/`에 생성한 뒤 Wasmtime runtime fixture를 실행한다.

```json
{
  "schemaVersion": 1,
  "id": "baseball-speed",
  "name": "baseball-speed",
  "version": "1.0.0",
  "label": "Baseball speed",
  "abiVersion": 1,
  "module": "plugin.wasm",
  "requiresLabels": ["pose"],
  "input": {
    "schema": "cvval.primary-result.v1",
    "targets": { "ball": ["ball.bbox.v2", "ball.custom.v1"] }
  },
  "output": {
    "schema": "baseball.speed.v1"
  },
  "limits": {
    "memoryBytes": 67108864,
    "fuel": 100000000
  },
  "files": [
    { "path": "plugin.wasm", "size": 12345, "sha256": "<64 lowercase hex characters>" }
  ]
}
```

`id`는 저장 키이자 명령행 선택자다. `name`은 기존 `IAnalysisTool.name`과 호환되는 표시/레거시 키이며 새 구현에서는 두 값을 같게 유지한다. 설치본 교체 시 ID가 같아도 버전·해시가 바뀌면 새 모듈로 취급한다. `requiresLabels`에는 v3 결과의 `targets` 키를 쓴다. `input.targets`는 요구 대상과 허용 schema ID 목록을 선언한다. 목록은 비어 있거나 중복일 수 없고, 실행 결과에 모든 요구 대상이 있으며 실제 schema ID가 허용 목록에 있어야 실행한다. plugin은 각 선언 schema별 입력 profile을 구현해야 하며 알 수 없는 schema의 필드를 target 이름으로 추론하면 안 된다.

## 분석 결과 라벨과 플러그인 호환

분석 결과 라벨은 매니페스트와 결과 파일의 `targets` 키다. `pose`, `ball`, `bat`은 기본 target ID이며 패키지가 사용자 정의 target을 추가할 수 있다. 기본 target ID도 패키지마다 사용자 정의 스키마 ID와 JSON Schema 정의를 선언한다. 별도의 `analysisLabels` 필드는 두지 않는다. GUI의 분석 대상 목록, CVValData의 결과 저장 키, 플러그인의 호환 라벨이 모두 같은 target ID를 사용한다.

플러그인 실행 조건은 다음과 같다.

- `requiresLabels`의 모든 ID가 결과의 `targets`에 존재한다.
- `input.targets`에 선언한 허용 스키마 ID 중 하나가 결과와 일치한다.
- 기본 실행은 두 조건을 만족하는 모든 설치 플러그인을 실행한다.
- `--plugin`은 호환되는 플러그인 중 실행할 ID를 제한한다. 호환되지 않는 ID를 명시하면 분석을 시작하기 전에 오류로 알린다.
- `--exclude-plugin`은 기본 실행 집합에서 ID를 제외한다.
- CLI의 분석 대상 옵션은 결과 `targets` 키를 선택하며, `type` 기반 선택지는 제공하지 않는다.

예를 들어 `targets.pose`를 제공하는 결과에서 `requiresLabels: ["pose"]` 플러그인이 실행 후보가 된다. 공·배트 결과에는 pose 플러그인이 실행되지 않는다. 플러그인이 pose와 ball 데이터 모두에 의존하면 `requiresLabels: ["pose", "ball"]`과 두 `input.targets`를 선언하여 두 결과 target 모두 제공되는 분석에서만 실행한다.

## 입력·출력 ABI

플러그인 모듈은 import를 선언하지 않고 `memory`, `cvval_plugin_alloc(i32) -> i32`, `cvval_plugin_run(i32, i32) -> i64`를 export한다. 호스트는 선택적으로 `_initialize()`를 먼저 부르고, 있으면 `cvval_plugin_init(ptr, len) -> i32`에 `{"abiVersion":1,"pluginId":"...","options":{}}`를 전달한다. init 반환값 0은 성공이다. `run`에는 **`PipelineResult` JSON 그대로** 전달하며 target schema metadata, 프레임 index/time, target별 status/items가 포함된다. 매니페스트의 `input.targets`는 `PipelineResult.targets`의 target ID와 허용 schema ID를 검증한다. 반환 i64의 상위 32비트는 출력 포인터, 하위 32비트는 출력 바이트 수다. 별도 `analysis` 래퍼를 중복 생성하지 않는다. 결과는 UTF-8 JSON이며 성공 시 JSON object여야 한다. 문자열, 숫자, 배열 또는 `null` 최상위 결과는 거부한다.

개념상 입력:

```json
{
  "schemaVersion": 1,
  "packageId": "yolo11n-ball",
  "packageVersion": "3.0.0",
  "targets": { "ball": { "id": "ball.bbox.v2", "sha256": "...", "definition": {} } },
  "frames": [{ "frameIndex": 0, "timestampUs": 0, "targets": { "ball": { "status": "detected", "items": [] } } }]
}
```

호스트는 영상 픽셀·비디오 핸들·`CVValData` 인스턴스를 전달하지 않는다. 플러그인이 프레임 시각에 따른 결과를 반환할 때는 JSON object 안에서 프레임 인덱스와 timestamp를 제공하고, Graph/Table이 표시할 각 지표는 열별 `values` 배열에 숫자 또는 `null`로 반환한다. 배열 위치는 `frames` metadata의 같은 위치에 대응한다. `labels`와 `label`은 표시 이름이며 `schemaId`와 `unit`은 결과의 의미를 식별한다.

```json
{
  "schemaId": "cvval.analysis-series.v1",
  "label": "Joint angle",
  "unit": "degree",
  "units": { "R_KNEE": "degree" },
  "labels": { "R_KNEE": "Right Knee" },
  "frames": [
    { "frameIndex": 0, "timestampUs": 0 },
    { "frameIndex": 1, "timestampUs": 33333 }
  ],
  "values": { "R_KNEE": [null, 127.4] }
}
```

이 객체는 Wasm ABI 반환값으로 호스트에 전달되며, 호스트는 이를 `analysisTools["baseball-speed"]`에 저장한다. Wasm이 프레임별 timestamp/index와 열별 `values` 배열을 함께 반환하므로 UI가 프레임 행을 다시 시계열 열로 변환하지 않는다. 각 values 배열의 원소 순서는 `frames`와 일치한다. `unit`은 공통 단위이며 한 series에 혼합 단위가 있으면 `units` map으로 value key별 단위를 제공한다. 결과 스키마 ID는 UI 모듈이 값의 의미와 단위를 확인할 수 있게 한다. Rust 결과 직렬화는 `schemaVersion: 1`이다. 기존 TS 구현에서 사용된 `schemaVersion: 3` 예시는 제거했으며 실제 결과 버전과 혼동하지 않도록 한다. 기존 `IAnalysisTool` 결과는 전환 기간에 함께 표시한다.

기본 Rust 플러그인 crate의 `src/series.rs`가 열별 시계열 배열과 프레임 메타데이터를 만든다. 각 계산기는 이 함수를 호출하고 `cvval_plugin_run`이 만든 JSON 객체를 ABI 반환 포인터로 내보낸다. 호스트는 Wasm 반환값을 파싱해 플러그인 ID 아래 저장하며 PipelineResult에도 보존한다. UI의 `analysis-series-adapter.ts`는 반환된 `values` 배열을 그대로 Graph/Table용 `AnalysisSeries`로 감싼다. CVValData와 UI 타입을 참조하므로 이 TypeScript 어댑터는 Wasm 실행 모듈에 포함하지 않는다.

## 격리와 수명

- Wasm은 WASI 없이 시작하고 파일·네트워크·시계·난수 권한을 기본 제공하지 않는다.
- 호스트는 메모리와 실행 fuel/시간 상한을 강제한다. Wasmtime은 메모리 1개와 table 1개(최대 1024 elements)만 허용한다. 실행 취소는 Wasm 실행을 중단하고 부분 객체를 저장하지 않는다.
- 입력 및 출력 JSON 바이트 크기에 상한을 둔다. JSON 파싱 실패, 상한 초과, 선언 스키마 위반은 플러그인 오류다.
- CLI는 명령마다 플러그인을 로드한다. Rust service는 설치본을 세션 캐시에 둘 수 있지만 매 실행 전에 ID·버전·콘텐츠 해시를 확인하고 설치/제거/교체 뒤 캐시를 무효화한다.
- 플러그인 실행은 순서가 지정되지 않는 한 선택된 ID의 정렬된 순서로 수행한다. 서로 다른 플러그인은 서로의 결과를 입력으로 받지 않는다. 의존성 실행이 필요하면 별도의 그래프 계약을 추가한다.

## CLI 계약 제안

```text
cv-val plugins
cv-val plugins --add-plugin <directory-or-zip>
cv-val plugins --remove-plugin <plugin-id>
cv-val analyze --input <video> --model <model-id> [--plugin <id> ...]
cv-val analyze --input <video> --model <model-id> [--exclude-plugin <id> ...]
```

기본 분석은 설치되고 활성화된 플러그인 중 결과 `targets`와 입력 스키마 조건이 맞는 플러그인을 실행한다. 반복 가능한 `--plugin`은 실행 목록을 명시적으로 제한하며, `--exclude-plugin`은 기본 목록에서 ID를 제외한다. 두 옵션을 한 요청에 함께 주면 모호성을 피하기 위해 인자 오류로 거부한다. 지정한 ID가 설치되지 않았거나 필요한 결과 target이 없다면 1차 추론을 시작하기 전에 오류를 반환한다. `--target`은 대상과 기본 모델을 선택하며, 출력 파일은 1차 결과와 이름 키 플러그인 결과 객체를 함께 포함한다.

## 상주 service 계약 제안

- service 프로세스는 설치·제거 및 활성 `CVValData` 세션의 플러그인 실행을 직렬화한다.
- 플러그인을 추가하면 설치를 검증·확정한 뒤, 활성 데이터에 필요한 입력이 이미 있을 때 해당 플러그인의 2차 분석을 즉시 실행한다. 결과 객체 저장이 끝난 다음 완료 이벤트를 보낸다.
- 필요한 1차 분석 결과가 아직 없으면 플러그인만 등록하고, 이후 1차 분석 결과가 확정될 때 실행한다.
- 추가 요청 중 실패하거나 취소되면 설치/결과 갱신을 원자적으로 처리한다. 기존 활성 결과를 부분 객체로 덮어쓰지 않는다.
- `run-missing-plugins`는 저장된 1차 결과로 누락된 플러그인을 실행한다. `plugins`에 ID를 지정하면 그 플러그인만 실행하며, 설치되지 않았거나 호환되지 않는 ID는 오류로 처리한다. `plugins`와 `disabledPlugins`를 함께 지정할 수 없다.
- IPC/서비스 이벤트는 `plugin:installed`, `plugin:analysis-started`, `plugin:analysis-completed`, `plugin:analysis-failed`를 사용하고 플러그인 ID와 데이터 세션 ID를 함께 보낸다. UI는 완료 이벤트 뒤 같은 이름 키 결과를 다시 읽는다.

현재 Rust service는 프레임 캐시 분석·모델 저장소를 소유하지만 렌더러의 `CVValData` 객체를 소유하지 않는다. 따라서 “추가 즉시 활성 데이터에 반영”은 서비스가 CVVal 데이터 세션 및 플러그인 결과 저장을 소유하도록 하거나, 렌더러와 서비스 사이에 버전이 지정된 snapshot/result IPC를 추가해야 한다. 두 경계 중 하나를 구현 설계에서 확정해야 한다.
