> 현재 구현과 이 설계 문서의 차이는 [백엔드 계약 점검](analysis/backend-contract-audit.md)을 참고하세요. 아래 예시의 `builtin`·`wasm-pose` 단계는 현재 실행기에서 지원하지 않습니다.

# 영상 분석 프레임워크 아키텍처 설계서

> ONNX · WebAssembly 기반 크로스 플랫폼 영상 분석 프레임워크
>
> 이 문서는 현재 코드와 후속 설계를 함께 다룬다. 현재 실행 경로는 [프로젝트 아키텍처](../ARCHITECTURE.md), [프레임 처리 메모](analysis/frame-processing.md), [백엔드 계약 점검](analysis/backend-contract-audit.md)을 기준으로 한다. 제안 또는 미결정으로 표시한 항목은 구현 계약이 아니다.
>
> 문서 버전: 0.5.0 · Rust 네이티브 CLI/서비스 및 브라우저 v3 실행기

## 1. 프로젝트 개요

### 1.1 목적

영상 파일을 입력받아 컴퓨터 비전 모델로 분석하고, 모델의 출력값을 분석 대상별 공통 데이터 규격으로 변환한다. 생성된 1차 분석 결과를 기반으로 추가적인 분석 및 시각화 기능을 제공한다.

특정 컴퓨터 비전 모델이나 분석 목적에 종속된 애플리케이션이 아니라, 모델과 연산 로직을 패키지 형태로 추가할 수 있는 범용 영상 분석 프레임워크를 구축한다.

### 1.2 핵심 목표

- ONNX Runtime을 이용한 모델 추론 및 플랫폼별 하드웨어 가속 지원
- WASM을 이용한 사용자 정의 전처리, 후처리 및 분석 대상 매핑
- 패키지에 정의된 가변 파이프라인 실행
- 새로운 모델과 매핑 로직 추가 시 원칙적으로 엔진 재컴파일 불필요
- 모델 독립적인 1차 분석 결과의 저장 및 재사용
- 확장 분석과 시각화 기능의 독립적인 개발 및 배포
- 데스크톱 CLI와 Electron UI 분리
- 향후 모바일 및 웹 환경으로의 이식성 확보

### 1.3 초기 개발 범위

현재 CLI·Electron·웹·모바일은 v3 파이프라인으로 분석하며 기존 UI에 결과를 표시한다. 실시간 카메라와 분산 실행은 후속 범위다.

## 2. 설계 원칙

| 구성 요소 | 책임 |
| --- | --- |
| Engine | 연산 단계 실행, 스케줄링 및 자원 관리 |
| Pipeline | 연산 단계의 구성 및 데이터 흐름 정의 |
| Stage | 하나의 실행 가능한 연산 단위 |
| ONNX | 컴퓨터 비전 모델 및 추론 그래프 정의 |
| WASM | 모델별 또는 사용자 정의 연산 정의 |
| Schema | 분석 데이터의 구조와 의미 정의 |
| 분석 패키지 (Analysis Package) | ONNX 모델, WASM 전처리·후처리 연산, 파이프라인 및 실행 메타데이터를 함께 배포 |
| 2차 분석 플러그인 (Secondary Analysis Plugin) | 1차 분석 결과를 입력받아 파생 지표·이벤트 등 2차 분석 결과 생성 |
| UI 모듈 (UI Module) | 1차 또는 2차 분석 결과를 영상 오버레이, 그래프, 표 등으로 시각화 |
| CLI / FFI / Web API | 플랫폼별 엔진 접근 인터페이스 |

**엔진은 개별 모델이나 분석 대상의 구현을 알 필요가 없어야 한다.** 단, 엔진이 지원하는 데이터 형식, 실행 유형, 연산자 및 ABI 범위 안에서만 새 패키지를 재컴파일 없이 실행할 수 있다.

모델별 매핑기는 해당 모델의 출력 규격과 분석 대상의 공통 규격에 의존한다. 2차 분석 플러그인은 1차 분석 결과의 공통 규격에 의존한다. UI 모듈은 1차 또는 2차 분석 결과의 규격에 의존한다. 역방향 의존성은 피한다.

## 3. 전체 아키텍처

```mermaid
flowchart TD
    V[원본 영상] --> D[Video Decoder]
    P[분석 패키지] --> L[Package Loader / Validator]
    L --> E[Pipeline Engine]
    D --> E
    E --> B[Built-in Executor]
    E --> O[ONNX Executor]
    E --> W[WASM Executor]
    B <--> M[Buffer Manager]
    O <--> M
    W <--> M
    E --> R[1차 분석 결과]
    R --> S[(결과 저장소)]
    S --> X[2차 분석 플러그인]
    X --> Q[2차 분석 결과]
    S --> U[UI 모듈]
    Q --> U
    V --> U
```

위 그림에서 Executor와 Buffer Manager 사이의 연결은 실행 및 데이터 접근 관계를 의미한다. 실제 연산 순서는 각 패키지의 Pipeline이 정의한다.

### 3.1 Engine Core

플랫폼 독립적인 공통 실행 코어를 제공한다.

| 모듈 | 책임 |
| --- | --- |
| Package Loader | 분석 패키지 로딩, 버전 및 파일 검사 |
| Pipeline Validator | Stage 연결, 의존성, 데이터 타입 검증 |
| Scheduler | Stage 실행 순서 결정, 작업 취소 및 오류 처리 |
| Buffer Manager | 영상 프레임과 텐서의 소유권 및 생명주기 관리 |
| Result Collector | 분석 대상별 결과 수집 및 스키마 검증 |
| Runtime Interface | 플랫폼별 Decoder 및 Executor 추상화 |

### 3.2 플랫폼별 Runtime

- Video Decoder: 영상을 디코딩하고 프레임 및 영상 시간 정보를 제공한다.
- ONNX Executor: ONNX 세션을 생성·재사용하며 추론을 실행한다.
- WASM Executor: 사용자 정의 연산 모듈을 격리된 실행 환경에서 실행한다.
- Built-in Executor: 리사이징, 색상 변환 등 엔진에서 제공하는 공통 연산을 수행한다.

Video Decoder는 파이프라인 외부의 프레임 공급자다. 독립 CLI와 Electron 서비스는 정적으로 연결된 FFmpeg 라이브러리를 사용한다. 웹·모바일은 MediaBunny와 WebCodecs를 사용한다.

디코더는 프레임 순번과 표시 시각을 제공한다. 분석은 다음 순번이 준비될 때까지 기다리며 준비 즉시 처리한다. 뒤 프레임이 먼저 준비되어도 앞 프레임을 건너뛰지 않는다. 디코더가 표시 순서를 확정한 프레임만 공개하고, 생산자와 소비자 사이의 대기 큐에 상한을 둔다. 모델 준비와 영상 열기는 입력이 모두 확정된 시점부터 동시에 진행할 수 있으며, 분석은 두 준비 조건을 충족한 첫 프레임부터 시작한다.

## 4. 파이프라인 설계

### 4.1 Stage 추상화

전처리, 추론, 후처리, 매핑을 엔진의 고정된 순서나 모듈로 강제하지 않는다. 분석 패키지가 필요한 Stage와 데이터 의존성을 정의한다.

Stage의 역할(role)과 실행 유형(type)은 별개다.

| 실행 유형 | 의미 | 사용 예 |
| --- | --- | --- |
| `builtin` | 엔진이 제공하는 표준 연산 | Resize, Letterbox, Normalize |
| `onnx` | ONNX 모델 실행 | 객체 검출, 자세 추정 |
| `wasm` | 사용자 정의 WASM 연산 | 전처리, NMS, 매핑, 좌표 복원 |

`preprocess`, `inference`, `postprocess`, `mapping`은 역할을 나타내며, Stage ID 또는 선택적인 메타데이터로 표현할 수 있다. 결과 수집과 검증은 초기에는 엔진의 책임으로 둔다.

ONNX는 새 모델의 기본 추론 형식이다. 기본 MediaPipe Pose는 v3 안에 포함한 Wasm ABI와 엔진으로 실행한다. ONNX Stage 요구 사항은 신규 ONNX 프로필에만 적용한다. 분석 대상과 추론 방식은 독립적으로 선언한다.

### 4.2 초기 순차 파이프라인과 DAG 확장

초기 실행기는 선언 순서대로 `프레임 → 전처리 → ONNX → Wasm 후처리·매핑 → 결과`를 수행한다. Stage는 입력과 출력을 선언하고 이전 Stage의 결과를 참조할 수 있다. 모델 두 개의 교체 가능성을 검증한 뒤, 프레임을 여러 모델에 분기하거나 결과를 합칠 요구가 생기면 DAG 실행을 추가한다.

아래 그림은 후속 DAG의 예시다.

```mermaid
flowchart TD
    F[Decoded Frame] --> A[WASM / Built-in Preprocess A]
    F --> B[WASM / Built-in Preprocess B]
    A --> C[ONNX Ball Detection]
    B --> D[ONNX Pose Estimation]
    C --> E[WASM Postprocess / Ball Mapper]
    D --> G[WASM Pose Mapper]
    A -->|좌표 변환 정보| E
    B -->|좌표 변환 정보| G
    E --> H[baseball]
    G --> I[player]
    H --> J[Primary Analysis Result]
    I --> J
```

이를 통해 하나의 프레임을 여러 모델에서 사용하거나, 전처리 결과를 공유하거나, 복수의 추론 결과를 하나의 Stage에서 결합할 수 있다.

프레임 간 상태를 갖는 추적 등의 연산은 동일 Stage 인스턴스 내부의 상태로 처리한다. DAG 자체에 순환 의존성을 추가하지 않는다. 상태가 있는 Stage는 프레임 순서를 보장하고, 탐색·재시작 시 초기화해야 한다.

### 4.3 현재 파이프라인

v3 실행기는 매니페스트의 Stage를 선언 순서로 실행한다. 포트 연결 규칙과 패키지 예시는 [v3 매니페스트](#52-매니페스트-예시)에 있다. 매핑과 모델별 후처리는 하나의 Wasm Stage에서 수행할 수 있다. 분기·결합을 스케줄링하는 DAG 실행은 후속 범위다.

### 4.4 Built-in 연산

현재 공용 실행기는 `image.rgb-nhwc-square.v1`, `image.rgb-nhwc-centered-square.v1`, `image.rgb-nchw.v1` 전처리를 지원한다. 텐서 배치와 변환 정보는 [공용 실행 경계](#73-v3-실행과-매퍼-abi)를 참고한다.

## 5. 분석 패키지

### 5.1 v3 ZIP 구조

ZIP 루트에 UTF-8 `manifest.json`을 둔다. 매니페스트에 `schemaVersion: 3`과 실행 순서대로 나열한 `stages`를 작성한다. `files`에 등록한 ONNX·Wasm·대상 스키마 파일은 모두 `assets/` 아래에 둔다.

```text
pipeline-yolo-ball.zip
├── manifest.json
└── assets/
    ├── model.onnx
    ├── map.wasm
    └── result.json
```

### 5.2 매니페스트 예시

아래 예시는 YOLO11n 공 모델의 포트 연결이다. 패키지 제작 시 각 파일의 바이트 수와 SHA-256을 실제 자산에서 계산한다.

```json
{
  "schemaVersion": 3,
  "id": "pipeline-yolo-ball",
  "label": "야구공 검출",
  "version": "1.0.0",
  "files": [
    { "path": "assets/model.onnx", "size": 10718414, "sha256": "c405cd408baab2b5ce3b290f090c6fc9ea42db63499e4a5281d3870c204bf68c" },
    { "path": "assets/map.wasm", "size": 2501, "sha256": "256ca247dad9e50a11015ede202b5438a9e9a2fae3688581ce7cccddc0e9c53f" },
    { "path": "assets/result.json", "size": 181, "sha256": "6e99ba6936ab254c85c8ab22b7a0d6e7ef905655ed30b9768cd7462855b9d6df" }
  ],
  "targets": {
    "ball": {
      "label": "야구공",
      "schemaId": "ball.bbox.v2",
      "schema": "assets/result.json"
    }
  },
  "stages": [
    {
      "id": "prepare",
      "type": "builtin",
      "operation": "image.rgb-nhwc-square.v1",
      "params": {
        "width": 640,
        "height": 640
      },
      "inputs": {
        "frame": {
          "type": "frame",
          "from": "$input.frame"
        }
      },
      "outputs": {
        "tensor": "tensor",
        "transform": "transform"
      }
    },
    {
      "id": "detect",
      "type": "onnx",
      "model": "assets/model.onnx",
      "inputs": {
        "x:0": {
          "type": "tensor",
          "from": "$prepare.tensor"
        }
      },
      "outputs": {
        "Identity:0": "tensor"
      }
    },
    {
      "id": "map",
      "type": "wasm",
      "module": "assets/map.wasm",
      "inputs": {
        "detections": {
          "type": "tensor",
          "from": "$detect.Identity:0"
        },
        "transform": {
          "type": "transform",
          "from": "$prepare.transform"
        }
      },
      "outputs": {
        "result": "result"
      }
    }
  ],
  "outputs": {
    "ball": "$map.result"
  }
}
```

v3 결과 라벨은 `targets` 키이며 CVValData의 도메인별 저장 키, GUI 분석 대상, 플러그인 호환 조건에 같은 ID를 사용한다. 별도 분석 label/type 필드는 두지 않는다. 기본 대상은 `pose`, `ball`, `bat`이고 패키지는 사용자 정의 target을 추가할 수 있다.

GUI의 분석 대상 선택지는 지원되는 v3 pipeline 패키지의 `targets` 키를 합쳐 만든다. 대상을 선택하면 해당 target을 선언한 패키지만 모델 목록에 표시한다. 새 v3 패키지는 새로운 target을 추가해 GUI 분석 대상 목록을 확장할 수 있다. 별도의 `type` 필드는 두지 않으며 v1·v2 패키지는 지원 범위가 아니다.

각 Stage 입력은 `from`과 `type`을 가진다. 영상은 `$input.frame`, 표시 시각은 `$input.timestamp_us`에서 제공된다. 그 외 입력은 먼저 선언한 Stage의 출력 포트에서 읽는다. 최소 하나의 ONNX 또는 `wasm-pose` Stage가 필요하다. ONNX 입력·출력 이름은 실제 모델과 정확히 일치해야 한다. 대형 모델의 `modelParts`는 `model` 뒤에 연결할 파일 경로를 순서대로 나열한다. 각 대상의 `outputs` 값은 `result` 타입 포트를 참조한다.

| 기본 target ID | 현재 제공 패키지의 스키마 예시 | 현재 제공 패키지의 관측 항목 |
| --- | --- | --- |
| `pose` | `pose.joints.v2` | 화면 좌표와 world 좌표 `{x, y, z}`, visibility를 담는 `joints` |
| `ball` | `ball.bbox.v2` | bbox 좌상단 `x`, `y`, 양수 `width`, `height`, 선택적 `confidence` |
| `bat` | `bat.mask.v1` | 경계 상자의 `x`, `y`, 양수 `width`, `height`, 선택적 `confidence`, 배트 마스크의 `outline` |

`bat.mask.v1`의 `outline`은 원본 영상 픽셀 좌표 `[x, y]`를 시계 방향으로 나열한 닫힌 다각형이다. 점은 최대 256개이며, 마스크가 없으면 빈 배열이다. 마스크 전체 대신 가장 큰 영역의 외곽선만 저장해 결과 크기를 줄인다. 3.0.0 이하 배트 패키지의 `bat.bbox.v1` 결과에는 `outline`이 없으며, 배트 궤적 오버레이는 이 결과를 상자로 표시한다.

위 스키마는 현재 내장 패키지의 출력 예시이며 `pose`, `ball`, `bat` target ID에 고정된 계약이 아니다. 각 패키지는 target ID에 맞는 버전 스키마와 JSON Schema 정의를 함께 선언할 수 있다. 같은 schema ID를 쓰는 패키지는 동일한 정의를 공유해야 한다. 좌표 단위와 항목 의미는 각 스키마 정의가 정한다. 사용자 정의 target은 `club.pitching-rubber`처럼 네임스페이스 ID를 사용하며, 모든 schema ID는 target ID로 시작하고 `.v1` 같은 버전으로 끝나야 한다. 패키지에서 여러 대상을 선언할 수 있다.

### 5.3 설치와 실행 검증

설치기는 ZIP 경로, 파일 집합, 크기, SHA-256, Stage 참조와 대상 스키마를 검사한다. 기본 target도 스키마 정의를 자유롭게 선언할 수 있다. 같은 스키마 ID를 공유하는 패키지의 정의가 다르면 설치를 거부하며, 호환되지 않는 변경은 새 스키마 ID 버전을 사용한다. 스키마 파일은 외부 참조 없이 값을 검증할 수 있는 JSON Schema 객체여야 한다. 제한된 키워드와 파일 크기는 [스키마 검증 코드](../backend/javascript/models/pipeline/result.ts)를 참고한다.

추론 워커는 사용하는 자산의 크기와 해시를 검증하고 ONNX 포트와 Wasm 매퍼 ABI를 검사한다. 현재 ONNX Runtime WASM 제공자의 지원 연산자와 모델 포트 계약을 충족해야 한다. [공용 실행 경계](#73-v3-실행과-매퍼-abi)에서 단계별 자료형을 확인할 수 있다.

## 6. 모델별 분석 매핑

### 6.1 역할

Mapper는 객체 추적기 자체를 의미하지 않는다. **모델에 종속적인 출력값을 분석 대상의 공통 규격으로 변환하는 연산**이다. 필요하면 필터링, 중심 계산, 좌표 복원, 복수 후보 처리 등을 포함할 수 있다.

예를 들어 원형 검출 알고리즘은 중심 좌표와 반지름을 출력하고, YOLO 계열 모델은 Bounding Box와 클래스 점수를 출력할 수 있다. YOLO 계열 매퍼는 bbox 좌표와 크기를 `ball.bbox.v2` 규격으로 반환한다.

```mermaid
flowchart LR
    A[모델 A: 중심 좌표] --> M1[모델 A Mapper]
    B[모델 B: Bounding Box] --> M2[모델 B Mapper]
    M1 --> R[baseball 공통 스키마]
    M2 --> R
    R --> X[속도 및 궤적 분석]
    R --> V[위치 시각화]
```

원형 검출 알고리즘을 실제 패키지에 사용하려면 ONNX 그래프 또는 지원되는 WASM/Built-in 연산 등으로 구현할 수 있어야 한다. OpenCV 네이티브 API 자체를 모든 플랫폼에서 직접 실행할 수 있다는 의미는 아니다.

### 6.2 매핑 계산 예시

YOLO의 후처리 결과가 원본 영상 좌표계의 `xyxy` Bounding Box라고 가정한다.

```json
{
  "bbox": [115, 80, 125, 90],
  "confidence": 0.98
}
```

매핑기는 중심 좌표를 다음과 같이 계산한다.

```text
x = (x1 + x2) / 2 = 120
y = (y1 + y2) / 2 = 85
```

해당 시점이 0.1초라면 공통 결과의 예시는 다음과 같다.

```json
{
  "sec": 0.1,
  "x": 120,
  "y": 85,
  "confidence": 0.98
}
```

Bounding Box가 모델 입력 좌표계에 있다면 전처리에서 기록한 리사이징 배율, 패딩, 회전 또는 크롭 정보를 사용하여 원본 영상 좌표계로 복원해야 한다. 동일한 스키마에 매핑된다는 사실이 모델 간 검출 정확도까지 동일함을 보장하지는 않는다.

## 7. Stage 데이터 인터페이스 및 WASM ABI

### 7.1 데이터 전달

ONNX의 일반적인 컴퓨터 비전 출력은 JSON이 아니라 수치 텐서다. 대량의 텐서나 영상 데이터를 Stage 사이에서 JSON으로 직렬화하지 않는다.

엔진은 타입이 있는 값과 버퍼 핸들을 통해 데이터의 생명주기를 관리한다.

```rust
// 개념적 Rust 인터페이스. 실제 ABI 구조체는 별도로 정의한다.
enum StageValue {
    Image(ImageHandle),
    Tensor(TensorHandle),
    Data(DataHandle),
    Number(f64),
    Boolean(bool),
}

struct TensorHandle {
    buffer_id: u64,
    dtype: DataType,
    shape: Vec<usize>,
    device: DeviceType,
}
```

Image에는 픽셀 형식, 크기, plane 및 stride 정보를 포함하고, Tensor에는 자료형, shape, 레이아웃, 메모리 위치를 포함한다. 구조화된 소규모 데이터는 초기에는 UTF-8 JSON을 활용할 수 있다.

```mermaid
flowchart LR
    A[WASM Preprocess] <--> B[(Buffer Registry)]
    C[ONNX Inference] <--> B
    D[WASM Postprocess] <--> B
```

버퍼 핸들은 엔진 내부의 추상화이며, WASM이 임의의 호스트 메모리 주소를 직접 역참조하는 수단이 아니다. WASM 선형 메모리 및 GPU 메모리와의 경계에서는 복사 또는 백엔드별 메모리 연결이 필요할 수 있다.

### 7.2 WASM ABI 초안

다음은 논리적인 생명주기 인터페이스이며, 실제 바이너리 ABI는 아니다.

| 함수 | 의미 |
| --- | --- |
| `init(config)` | 모듈 및 세션 초기화 |
| `process(inputs)` | 프레임 또는 배치에 대한 연산 수행 |
| `flush()` | 버퍼링된 결과 반환 |
| `reset()` | 상태 초기화 |
| `destroy()` | 자원 해제 |

초기 버전은 브라우저와 네이티브 런타임에서 모두 구현하기 쉬운 Core WebAssembly와 명시적인 host import/export 규격을 우선 검토한다. WASI 또는 Component Model은 필수로 요구하지 않는다.

ABI 명세에서 별도로 확정할 사항:

- 함수 시그니처, 데이터 타입 및 오류 코드
- 선형 메모리의 할당·해제 책임과 버퍼 소유권
- 포인터/길이, 정렬, 바이트 순서 및 최대 크기
- 입력·출력 포트 조회 및 버퍼 읽기/쓰기 방식
- 모듈 인스턴스 재사용 및 상태 초기화 규칙
- 실행 시간, 메모리 및 출력량 제한
- ABI 버전 호환성 및 SDK 테스트 벡터

### 7.3 v3 실행과 매퍼 ABI

v3 CLI는 설치된 패키지를 `cv-val analyze --input video.mp4 --model <id>`로 선택한다. 출력 기본값은 `.pipeline.json`이다. 모델 준비와 영상 열기를 겹쳐 실행하고, 프레임을 한 장씩 워커에 전달해 표시 순서를 유지한다. 작업 취소나 시작 실패 시 워커와 영상 세션을 닫는다.

- 전처리는 `image.rgb-nhwc-square.v1`, `image.rgb-nhwc-centered-square.v1`, `image.rgb-nchw.v1`을 지원한다. 중앙 패딩 모델의 매퍼는 변환 크기에서 패딩 오프셋을 계산한다. `params.width`와 `params.height`로 크기를 지정한다. RGB를 이중선형으로 리사이즈한 float32 텐서와 `[원본 너비, 원본 높이, 입력 너비, 입력 높이, 패딩 적용 너비, 패딩 적용 높이]` float32 배열을 출력한다.
- ONNX Stage의 입출력 이름은 실제 모델 이름과 일치해야 한다. CLI와 브라우저 워커는 ONNX Runtime WASM을 사용하며, Stage 사이의 텐서는 CPU float32로 전달한다.
- Wasm 매퍼는 `cvval_stage.input_size(index)`, `input_read(index, pointer, length)`를 가져올 수 있다. 인덱스는 선언된 입력 순서다. 텐서·변환은 float32 바이트, 표시 시각은 little-endian u64 마이크로초다.
- 매퍼는 `memory`, `cv_stage_process()`, `cv_stage_output_ptr()`, `cv_stage_output_len()`을 내보낸다. `process`가 0을 반환하면 UTF-8 JSON인 `{status, items}`를 읽고 대상 스키마와 대조한다. 매퍼는 작업 내에서 재사용되며 새 작업에서 초기화된다.

`wasm-pose` Stage는 `package`가 가리키는 내부 v2 자세 매니페스트와 해당 자산으로 실행한다. 프레임 하나를 입력으로 받고, 정규화한 화면 좌표를 픽셀로 복원하고 world 좌표와 visibility를 보존해 `pose.joints.v2` 결과를 반환한다. 브라우저에서는 지원되는 환경에서 기존 WebGL 호스트를 사용하고, 독립 CLI의 v3 자세는 패키지의 CPU Wasm 엔진으로 실행한다.

## 8. 분석 결과 데이터 규격

### 8.1 1차 분석 결과

1차 분석 결과는 모델의 원시 텐서가 아니라 분석 대상별 표준화된 데이터를 의미한다.

```json
{
  "schemaVersion": 1,
  "packageId": "pipeline-yolo-ball",
  "packageVersion": "1.0.0",
  "targets": {
    "ball": {
      "id": "ball.bbox.v2",
      "label": "야구공",
      "sha256": "fa8229903355a08cba52cb766758e560257c311d16ed84accadd0358b6905f93",
      "definition": {
        "type": "object",
        "required": [
          "x",
          "y",
          "width",
          "height"
        ],
        "additionalProperties": false,
        "properties": {
          "x": {
            "type": "number"
          },
          "y": {
            "type": "number"
          },
          "width": {
            "type": "number",
            "exclusiveMinimum": 0
          },
          "height": {
            "type": "number",
            "exclusiveMinimum": 0
          },
          "confidence": {
            "type": "number",
            "minimum": 0,
            "maximum": 1
          }
        }
      }
    }
  },
  "frames": [
    {
      "frameIndex": 0,
      "timestampUs": 0,
      "targets": {
        "ball": {
          "status": "not_detected",
          "items": []
        }
      }
    },
    {
      "frameIndex": 1,
      "timestampUs": 70000,
      "targets": {
        "ball": {
          "status": "not_detected",
          "items": []
        }
      }
    }
  ]
}
```

엔진은 대상 ID와 스키마 ID를 포함해 사용자 정의 결과도 같은 외부 구조로 저장한다. 별도 모델 없이 다시 열어 검증할 수 있도록 사용자 정의 스키마 정의와 해시를 결과 파일에 포함한다. 기본 대상의 스키마는 엔진이 제공한다. 전용 시각화가 없는 대상은 대상 이름, 분석 상태와 시간별 결과를 일반 목록으로 표시한다. 오버레이나 확장 분석은 해당 대상·스키마를 지원하는 모듈이 있을 때 제공한다.

위 규격은 단일 야구공을 분석하는 예시다. 복수 객체를 지원하는 대상에서는 관측 ID 또는 지속적인 객체 ID, 한 시점에 여러 관측값을 표현하는 규칙을 정의해야 한다.

### 8.2 시간 및 좌표 규칙

- 결과 시각은 디코더 PTS와 time base를 기준으로 재생 타임라인에 정규화한 정수 마이크로초 `timestampUs`다. 첫 프레임은 0부터 시작한다. 런타임이 밀리초나 엄격히 증가하는 시각을 요구하면 별도 입력값으로 변환한다. 런타임에 전달한 보정 시각으로 결과의 원본 표시 시각을 덮어쓰지 않는다.
- 프레임 인덱스는 보조 식별자로 사용할 수 있지만 시간의 대체값으로 사용하지 않는다. 가변 프레임레이트 영상도 고려한다.
- 외부 API에서 `sec`가 필요하면 `timestampUs / 1_000_000`으로 변환한다. 서로 불일치하는 시간 필드를 중복 저장하지 않는다.
- 기본 좌표는 원본 표시 영상의 좌측 상단을 원점으로 하는 픽셀 좌표로 정의한다. 회전 메타데이터, 종횡비 및 크롭 적용 기준도 명시한다.
- 미검출과 미처리 프레임, 모델 추정값을 구분한다. 미검출을 좌표 `(0, 0)`으로 표시하지 않는다.
- 신뢰도는 선택 필드로 두고 모델별 산출 의미를 기록한다. 서로 다른 모델의 confidence를 동일한 확률로 간주하지 않는다.
- 재현성을 위해 패키지 및 모델 해시, 전처리 설정, 실행 백엔드, 영상 식별 정보 등을 필요에 따라 저장한다.

### 8.3 저장 형식

현재 실행기는 전체 결과를 메모리에 모아 `.pipeline.json`으로 저장한다. 앱에서 다시 읽을 때 파일 상한은 128 MiB다. 대규모 영상용 스트리밍 저장, NDJSON, 인덱스 가능한 바이너리 형식은 후속 범위다.

저장 형식과 논리 스키마는 분리한다. 저장 형식이 바뀌어도 2차 분석 플러그인과 UI 모듈가 사용하는 데이터 인터페이스는 유지하도록 한다.

## 9. 확장 분석 및 시각화

### 9.1 2차 분석 플러그인

2차 분석 플러그인은 1차 분석 결과에서 분석 목적에 맞는 새로운 데이터를 추출하는 모듈이다. 모델 추론을 반복하지 않는 것을 기본으로 한다.

| 확장 분석 | 요구 분석 대상 | 결과 예 |
| --- | --- | --- |
| Baseball Trajectory | `ball` | 이동 궤적 |
| Baseball Speed | `ball` | 시간별 이동 속도 |
| Player Motion | `player` | 자세 변화 및 관절 각도 |
| Hit Timing | `ball`, `bat` | 타격 시점 후보 |

플러그인은 단일 분석 대상에만 고정하지 않고 필요한 대상 및 스키마를 선언할 수 있도록 한다.

```json
{
  "id": "baseball-speed",
  "version": "1.0.0",
  "extension_api_version": 1,
  "runtime": "wasm",
  "module": "analyzer.wasm",
  "requires": {
    "ball": "ball.bbox.v2"
  },
  "output_schema": "baseball.speed.v1"
}
```

Wasm 플러그인의 매니페스트, 입력·출력 ABI, 격리 및 CLI/service 동작은 [2차 분석 플러그인 계약 초안](analysis/wasm-plugin-contract.md)을 참고한다. 이 계약은 제안이며 현재 구현 계약이 아니다. Wasm을 적용하면 데스크톱과 웹에서 같은 모듈을 사용할 수 있지만, 각 플랫폼의 런타임 연결과 결과 저장은 별도로 구현해야 한다.

실제 투구 속도(km/h)를 얻으려면 영상 좌표뿐 아니라 카메라 보정, 실제 거리 또는 3차원 복원 등 추가 정보가 필요하다. 해당 정보가 없다면 픽셀/초 단위로 표현하거나 계산 불가 상태를 반환한다.

### 9.2 UI 모듈

UI 모듈은 화면에 결과를 표현하는 애플리케이션 구성 요소다. Graph/Table/영상 오버레이가 이에 해당하며, 1차 분석 결과와 2차 분석 플러그인의 출력을 소비한다. UI 모듈은 분석 계산을 소유하지 않는다. 필요하다면 특정 플러그인의 결과를 요구할 수 있지만, 플러그인은 UI 모듈이나 UI 런타임에 의존하지 않는다.

영상 오버레이는 `requires`에 필요한 1차 분석 대상과 2차 분석 플러그인 ID를 선언한다. 결과가 없으면 영상 모듈 설정이 안내를 표시하고, 누락된 플러그인만 실행하도록 앱에 요청한다. 실행은 데스크톱에서 네이티브 서비스가, 웹에서 Worker가 맡는다.

내장 오버레이는 `OverlayRegistry`에 등록한다. 설정에서 제거한 오버레이는 모든 영상 패널에서 숨기고, 패널별 표시 여부는 각 패널 설정에 저장한다. 외부 오버레이는 [JSON 정의](analysis/overlay-definition.md)로 등록하며 코드를 실행하지 않는다.

```mermaid
flowchart TD
    R[1차 분석 결과] --> P[위치 오버레이]
    R --> S[속도 분석 플러그인]
    R --> T[궤적 분석 플러그인]
    S --> C[속도 그래프]
    T --> V[궤적 보기]
    R --> V
```

허용되는 의존 방향(사용자 → 의존 대상):

- UI 모듈 → 1차 분석 결과 스키마
- UI 모듈 → 2차 분석 플러그인 API / 결과 스키마
- 2차 분석 플러그인 → 1차 분석 결과 스키마
- 모델 매퍼 → 모델 출력 규격 / 1차 분석 결과 스키마

반대로 2차 분석 플러그인이 특정 UI 모듈에 의존하거나 Engine이 특정 플러그인 및 UI 모듈에 의존하는 구조는 피한다.

동일한 분석 결과를 여러 플러그인에서 재사용하고, 분석 결과의 해시와 플러그인 버전·설정 등을 키로 계산 결과를 캐시할 수 있다.

## 10. 데스크톱 아키텍처: CLI + Electron

### 10.1 구성

```mermaid
flowchart TD
    subgraph Electron
        R[Renderer: Video / Visualization]
        X[Extension Worker]
        P[Preload: contextBridge]
        M[Main Process: Job Manager]
        R <--> X
        R <--> P
        P <--> M
    end
    M -->|spawn / stdin| C[Native CLI]
    C -->|stdout events / stderr logs| M
    C --> E[Engine Core]
    E --> A[Analysis Package]
    E --> F[(Analysis Result File)]
    F --> M
    V[Original Video] --> E
    V --> R
```

CLI는 독립적으로 사용할 수 있는 분석 실행 프로그램이다. Electron은 CLI의 클라이언트이며, Engine Core는 CLI 자체에 종속되지 않는다.

Electron Renderer는 영상 재생, 시각화, 프로젝트 UI를 담당하고, Main Process는 CLI 실행 및 작업 생명주기를 관리한다. CPU 집약적인 확장 분석은 가능하면 Worker 등에서 실행하여 UI를 차단하지 않는다.

### 10.2 CLI 명령 예시

Rust `cv-val` 실행 파일은 `inspect`, `validate`, `export`, `models`, `analyze` 명령을 제공한다. Electron은 같은 실행 파일을 `service` 인자로 상주 모드에서 실행한다. 아래 `cvengine` 예시는 장기 외부 CLI 계약의 제안이며 현재 명령이 아니다.

```bash
cvengine analyze \
  --input baseball.mp4 \
  --package baseball-detection.zip \
  --output result.json \
  --events ndjson

cvengine package inspect baseball-detection.zip
cvengine package validate baseball-detection.zip
cvengine capabilities
cvengine version
```

| 명령 | 역할 |
| --- | --- |
| `analyze` | 영상 분석 실행 |
| `package inspect` | 패키지 메타데이터 조회 |
| `package validate` | 패키지 및 실행 환경 호환성 검사 |
| `capabilities` | 런타임, 하드웨어 가속, 지원 기능 조회 |
| `version` | 엔진 및 프로토콜 버전 조회 |

### 10.3 CLI 통신 프로토콜

| 채널 | 용도 |
| --- | --- |
| 실행 인자 | 분석 요청 및 옵션 |
| stdin | 취소 등 선택적인 작업 제어 |
| stdout | NDJSON 형태의 구조화된 이벤트 |
| stderr | 진단 및 디버깅 로그 |
| 결과 파일 | 1차 분석 데이터 |
| 종료 코드 | 성공, 오류, 취소 구분 |

```jsonl
{"event":"started","protocol_version":1,"job_id":"job-001"}
{"event":"progress","job_id":"job-001","processed_frames":120,"progress":0.2}
{"event":"progress","job_id":"job-001","processed_frames":480,"progress":0.8}
{"event":"completed","job_id":"job-001","output":"result.json"}
```

진행률 산출이 불가능한 입력에서는 `progress`를 `null`로 반환할 수 있다. `completed`는 결과 저장이 정상적으로 완료된 뒤 발생해야 한다. 성공 판단에는 종료 코드 및 결과 검증도 함께 사용한다.

독립 CLI는 명령 단위로 실행한다. Electron은 기존 상주 분석 워커와 IPC를 사용해 모델 세션을 재사용한다. 위 NDJSON 계약은 외부 클라이언트가 필요할 때 추가할 수 있는 예시다. 취소는 현재 IPC로 전달하고, 워커가 응답하지 않으면 플랫폼별 프로세스 종료 방식을 사용한다. 불완전한 결과는 정상 완료 파일과 구분하고, 임시 파일 작성 후 원자적 교체 등으로 결과 손상을 방지한다.

### 10.4 Electron 연동 예시

```typescript
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

const child = spawn(enginePath, [
  "analyze",
  "--input", videoPath,
  "--package", packagePath,
  "--output", resultPath,
  "--events", "ndjson"
], { shell: false, stdio: ["pipe", "pipe", "pipe"] });

const lines = createInterface({ input: child.stdout });
lines.on("line", (line) => {
  try {
    const event = JSON.parse(line);
    // 이벤트 스키마 검증 후 UI에 전달
    onEngineEvent(event);
  } catch (error) {
    onProtocolError(error);
  }
});

child.stderr.on("data", (chunk) => onEngineLog(chunk));
child.on("error", onSpawnError);
child.on("close", (code, signal) => onEngineExit(code, signal));
```

예시는 통신 방식만 설명한다. 실제 구현에서는 오류 처리, 이벤트 유효성 검사, 취소, 로그 크기 제한 및 IPC 접근 권한 제어를 추가한다.

Renderer에서 직접 CLI를 실행하지 않는다. `contextIsolation`, sandbox를 활성화하고 Node 통합을 비활성화한 상태에서 Preload가 필요한 최소 API만 제공하도록 한다. Main Process는 입력 경로 및 인자를 검증하고 허용된 엔진 실행 파일만 실행한다.

### 10.5 영상 재생과 분석 결과 동기화

Electron의 기존 코어 영상 세션을 분석과 재생에 공유한다. UI는 필요한 프레임을 요청한다. 사용자 입력으로 탐색하면 재생 커서만 이동하며, 상태가 있는 분석 Stage는 분석 재시작이나 분석 입력 위치 변경 시 리셋한다.

재생 중 현재 영상 시간과 분석 결과의 timestamp를 비교하여 Canvas/SVG 등의 오버레이를 표시한다. 가능하면 `requestVideoFrameCallback`을 활용하고, 표시 좌표 변환에는 영상의 실제 표시 영역, 종횡비 및 레터박스 영역을 고려한다.

Electron에서 재생할 수 없는 코덱은 재생용 프록시를 생성하는 방안을 검토한다. 프록시를 사용할 경우 원본과 프록시의 시간 대응 관계를 유지해야 한다.

## 11. 크로스 플랫폼 전략

### 11.1 재사용 범위

```mermaid
flowchart TD
    P[공통 패키지: ONNX / WASM / Pipeline / Schema] --> E[Common Engine Core]
    E --> D[Desktop Backend]
    E --> M[Mobile Backend]
    E --> W[Web Backend]
    D --> C[CLI / Electron]
    M --> F[FFI / Mobile UI]
    W --> J[JavaScript / Web Worker / Web UI]
```

| 구성 요소 | Desktop | Mobile | Web |
| --- | --- | --- | --- |
| 모델 및 모듈 | ONNX / WASM | ONNX / WASM | ONNX / WASM |
| 파이프라인·스키마 | 공통 | 공통 | 공통 |
| 엔진 호출 | 독립 CLI / Electron IPC | WebView의 JS API / Worker | JS API / Worker |
| 영상 디코더 | Rust CLI / 서비스의 정적 FFmpeg 라이브러리 | MediaBunny / WebCodecs | MediaBunny / WebCodecs |
| 신규 ONNX 추론 | Rust CLI / 서비스의 ONNX Runtime | 브라우저 실행기. 네이티브 ONNX 사용 여부는 플랫폼에 따라 다름 | ONNX Runtime Web (WebGPU → WebGL → WASM 폴백) |
| WASM | Wasmtime | Wasmtime 또는 브라우저 실행기 | 브라우저 WebAssembly |
| UI | Electron | 네이티브 UI 또는 WebView | Web App |

패키지 규격과 엔진 코어의 상당 부분을 공유하는 것이 목표다. 플랫폼별 실행기까지 동일한 바이너리나 코드로 구현된다는 의미는 아니다.

### 11.2 플랫폼별 제약

- Desktop: OS/CPU별 CLI와 런타임 라이브러리 패키징, GPU 가속 백엔드 관리가 필요하다.
- Android: 네이티브 라이브러리와 앱 바인딩, 메모리 및 배터리 사용량을 검증한다.
- iOS: WASM JIT 사용 가능성을 전제하지 않고 인터프리터 또는 앱에 포함 가능한 실행 방식을 검토한다. 외부 다운로드 코드 관련 앱 심사 및 배포 정책은 출시 전 별도로 확인한다.
- Web: ORT Web 지원 연산자, WebGPU, WebCodecs 및 코덱 지원 여부를 검증한다. WASM 스레딩 사용 시 브라우저의 cross-origin isolation 등 필요한 조건을 확인한다. Worker에서 연산을 수행한다.

웹·Capacitor는 TypeScript v3 실행기와 브라우저 워커를 사용하며, Rust CLI와 같은 v3 매니페스트 및 결과 스키마를 대상으로 한다. 실행 백엔드는 별개다. 브라우저 워커는 단일 스레드 ONNX Runtime Web WASM 제공자를 사용하며, 설정된 경우 WebGPU와 WebGL을 먼저 시도하고 WASM으로 폴백한다. WebCodecs 영상 세션에서 표시 순서대로 프레임을 받는다. 웹 빌드는 모듈 워커를, Capacitor 앱은 필요할 때 로드하는 인라인 워커를 사용한다. iOS 실기 호환성은 추가 확인이 필요하며 Android 실기 지원은 후순위다.

6단계 모델 교체와 CLI·Electron·웹·iOS 시뮬레이터 측정 결과는 [v3 검증 보고서](video-analysis-validation.md)에 기록했다.

ONNX 파일과 WASM 모듈이 동일하더라도 지원 연산자, 가속기, WASM 기능 및 수치 오차는 플랫폼별로 다를 수 있다. 패키지 로딩 시 capability 검사를 수행하고, 호환되지 않는 패키지는 명시적으로 거부하거나 허용된 대체 백엔드로 실행한다.

### 11.3 공통 클라이언트 인터페이스

```typescript
interface AnalysisEngine {
  getCapabilities(): Promise<Capabilities>;
  inspectPackage(source: PackageSource): Promise<PackageInfo>;
  analyze(request: AnalysisRequest): AnalysisJob;
}

interface AnalysisJob {
  events: AsyncIterable<AnalysisEvent>;
  result: Promise<AnalysisResultRef>;
  cancel(): Promise<void>;
}
```

TypeScript 인터페이스는 UI 측의 개념적 계약이다. Desktop은 Rust CLI/IPC, Mobile과 Web은 현재 JS 코어와 Worker를 사용하며, 모바일 네이티브 브리지는 후속 선택지다. 대형 결과 전체를 반드시 한 번에 반환할 필요는 없으며 `AnalysisResultRef`를 통해 필요한 구간만 조회할 수 있게 확장한다.

## 12. 성능 및 자원 관리

### 12.1 최적화 원칙

- ONNX Session과 WASM 인스턴스를 작업 내에서 재사용한다.
- 영상 및 텐서 버퍼를 사전 할당하거나 풀링한다.
- 대규모 수치 데이터는 바이너리로 전달한다.
- GPU↔CPU 및 Native↔WASM 메모리 전송 횟수를 최소화한다.
- 같은 전처리 결과를 여러 모델에서 공유할 수 있도록 한다.
- 큐의 최대 크기를 제한하고 backpressure를 적용한다.
- 후처리를 ONNX 그래프에 포함할 수 있는 경우 성능 및 플랫폼 호환성을 비교한다.
- Stage별 프로파일링을 제공한다.

### 12.2 메모리 전달량 예시

FHD RGB8 프레임은 `1920 × 1080 × 3 = 6,220,800 bytes`이며, 초당 60프레임에서 한 번씩 복사하면 약 373 MB/s의 데이터 전달량이 발생한다. Float32 `[1, 84, 8400]` 텐서는 프레임당 약 2.82 MB, 초당 60프레임 기준 약 169 MB/s다.

이는 복사 대상의 이론적 크기일 뿐 실측 대역폭이나 처리 성능을 의미하지 않는다. 실제 병목은 디코딩, 추론, 메모리 할당, GPU 전송, WASM 실행 방식 등에 따라 달라진다.

### 12.3 벤치마크 항목

| 항목 | 측정 내용 |
| --- | --- |
| 시작 지연 | 분석 요청부터 첫 프레임 결과가 공개될 때까지의 시간. 미검출 결과도 포함 |
| 모델 준비 | 자산 읽기·다운로드, 해시 검증, Wasm 컴파일 및 세션 초기화 시간 |
| 디코딩 | 열기부터 첫 프레임까지의 시간, 이후 FPS와 프레임당 시간, 가속 폴백 여부 |
| 전처리 | Built-in 대비 WASM 소요 시간 |
| 모델 추론 | 백엔드별 지연 및 처리량 |
| 후처리·매핑 | Stage별 실행 시간 |
| 메모리 전달 | 복사 횟수 및 크기, GPU 전송 시간 |
| 전체 파이프라인 | 처리 FPS, 전체 분석 시간, p50/p95 지연 |
| 자원 사용 | Peak RAM/VRAM, 모바일 발열 및 배터리 |
| 정확성 | 모델별 결과와 플랫폼 간 허용 오차 |

같은 기기·영상·모델에서 기존 경로와 신규 경로를 비교한다. 새 프로세스와 캐시가 재사용되는 반복 실행을 구분하고, 선택한 디코더·추론 백엔드와 결과 오차를 함께 기록한다. 모델과 디코더 준비 시간이 겹치는 경우 첫 결과 시간은 각 단계 시간을 합산하지 않고 실제 경과 시간으로 측정한다. 목표치는 기준 측정 후 확정한다.

## 13. 보안 및 오류 처리

- 외부 패키지는 신뢰할 수 없는 입력으로 취급한다.
- WASM은 기본적으로 파일 시스템과 네트워크 접근 권한을 부여하지 않는다.
- WASM의 메모리, 실행 시간 또는 연산량, 출력 데이터 크기를 제한한다. 적용 방식은 런타임별로 구현한다.
- ONNX 사용자 정의 네이티브 연산자는 기본적으로 비활성화하고, 모델 크기와 텐서 크기 등 자원 제한을 둔다.
- 패키지의 압축 파일 경로 및 외부 파일 참조를 검사한다.
- CLI와 UI 프로세스의 분리는 장애 격리에 도움이 되지만, 그 자체가 운영체제 수준의 보안 샌드박스를 보장하지는 않는다.
- Stage 오류에는 Stage ID, 오류 코드 및 진단 정보를 포함한다.
- 취소 또는 실패 시 ONNX, WASM, 디코더 및 임시 버퍼 자원을 정리한다.
- 일부 Stage가 실패한 데이터를 정상 결과로 저장하지 않는다. 부분 성공 허용은 명시적 정책으로 둔다.

## 14. 추천 프로젝트 디렉터리

아래 트리는 장기적인 책임 구분 예시이며 현재 저장소의 디렉터리 트리가 아니다. 현재 구현의 실제 경로는 [프로젝트 아키텍처](../ARCHITECTURE.md)를 참고한다. Desktop 분석 코어와 CLI는 Rust로 구현되어 있고 브라우저 실행기는 TypeScript다.

```text
project/
├── engine/
│   ├── core/                  # Pipeline, Scheduler, Buffer, Result
│   ├── package/               # Manifest, Loader, Validator
│   ├── decoder/               # 플랫폼별 영상 입력
│   ├── runtime-onnx/
│   ├── runtime-wasm/
│   ├── runtime-builtin/
│   ├── cli/                   # 데스크톱·서버용 CLI
│   ├── ffi/                   # 모바일용 바인딩 (후속)
│   └── web/                   # 웹용 바인딩 (후속)
├── sdk/
│   ├── package-spec/
│   ├── pipeline-spec/
│   ├── schemas/
│   ├── wasm-sdk/
│   ├── extension-sdk/
│   └── engine-client/
├── packages/
│   ├── analysis/
│   │   └── baseball-detection/
│   └── extensions/
│       ├── baseball-speed/
│       └── baseball-trajectory/
├── frontend/
│   ├── visualization/
│   ├── extension-runtime/
│   ├── video-player/
│   └── components/
├── apps/
│   ├── desktop/
│   │   ├── main/
│   │   ├── preload/
│   │   └── renderer/
│   ├── web/                   # 후속
│   └── mobile/                # 후속
├── tests/
│   ├── conformance/
│   ├── integration/
│   └── fixtures/
└── docs/
    ├── architecture.md
    ├── package-spec.md
    ├── pipeline-spec.md
    ├── wasm-abi.md
    └── cli-protocol.md
```

초기에는 모든 디렉터리를 독립 라이브러리로 나눌 필요는 없다. 책임 경계를 유지하되 실제 코드와 테스트가 생기는 시점에 모듈을 분리한다.

## 15. 구현 로드맵

| 단계 | 구현 범위 | 완료 기준 |
| --- | --- | --- |
| 1. 규격 확립 | 기존 ZIP·Wasm v2 호환성과 신규 ONNX 프로필, 순차 Stage, 공통 결과 규격 | 기존 패키지와 신규 예제를 각 실행 경로로 검증 |
| 2. Rust CLI 및 순차 v3 실행기 | 영상 디코딩, ONNX, Wasm Stage, 결과 저장 | 대표 입력에서 공통 분석 스키마 출력 |
| 3. 교체 가능성 검증 | 다른 ONNX 공 검출 모델과 전용 Mapper 추가 | 같은 영상에서 엔진·UI 수정 없이 동일 공통 스키마 출력. 첫 결과 시간, 처리량, 메모리, 정확도 기록 |
| 4. Electron 연동 | Rust 상주 서비스, 진행률, 취소, 영상 캐시 | 결과와 영상 타임라인 동기화 |
| 5. 확장 분석 및 시각화 | 2차 분석 플러그인, UI 모듈 | 원본 모델 재추론 없이 추가 값 표시 |
| 6. 최적화 및 안정화 | 버퍼 재사용, 프로파일링, 보안 및 오류 처리 | 벤치마크와 실패·취소 테스트 통과 |
| 7. 브라우저·모바일 실행기 | Web Backend, Mobile Backend | 같은 패키지 스키마의 플랫폼별 호환성 검증 |

### 15.1 초기 검증 시나리오

1. 야구공 검출 ONNX 모델과 WASM 매핑기를 포함한 패키지를 작성한다.
2. CLI에서 영상 파일을 분석하고 `ball.bbox.v2` 결과를 생성한다.
3. 검출 결과가 없는 프레임 및 가변 프레임레이트 영상에서도 타임스탬프가 올바른지 확인한다.
4. 다른 출력 구조의 ONNX 모델과 전용 Mapper를 추가하여 동일한 공통 스키마로 변환한다.
5. Electron이 두 모델의 결과를 동일한 시각화 모듈로 표현하는지 확인한다.
6. 기존 결과 파일에 새로운 Extension을 적용하고 추론이 다시 실행되지 않는지 확인한다.
7. 기본 세 대상에 없는 사용자 정의 대상 패키지를 설치해, 엔진 수정 없이 분석·저장·다시 열기가 가능한지 확인한다. 출력 누락·스키마 불일치·ID 충돌은 거부한다.
8. 잘못된 패키지, WASM 오류 및 작업 취소 시 엔진이 정상적으로 자원을 해제하는지 확인한다.

새 ONNX 프로필을 모바일·웹에 적용하기 전에 동일 패키지로 최소 WASM ABI와 데이터 전달 호환성을 확인한다.

## 16. 확정 방향 및 미결정 사항

### 16.1 논의에서 확립된 설계 방향

- ONNX를 기본 모델 실행 규격으로 채택한다.
- 모델에 종속된 매핑 로직을 패키지에서 제공하고 WASM으로 실행할 수 있도록 한다.
- 전처리, 추론, 후처리 및 매핑을 파이프라인 단계로 구성한다.
- 1차 분석 결과를 분석 대상별 공통 규격으로 표준화한다.
- 확장 분석과 시각화를 분리하되, 시각화가 확장 분석에 의존하는 것은 허용한다.
- 데스크톱은 CLI 기반 엔진과 Electron UI를 사용한다.
- 웹과 Capacitor는 같은 순차 실행기를 브라우저 워커로 사용한다.

### 16.2 추가 제안 및 검토 사항

| 항목 | 현재 제안 / 미결정 내용 |
| --- | --- |
| 구현 언어 | Desktop CLI·서비스는 Rust, 브라우저 실행기와 UI는 TypeScript |
| 패키지 컨테이너 | 기존 ZIP 유지. 순차 실행 패키지는 `schemaVersion: 3` |
| 파이프라인 | 순차 Stage로 시작. 분기·결합 요구가 생기면 DAG 확장 |
| WASM 런타임 / ABI | Core WebAssembly 매퍼와 `cvval_stage` ABI 적용. 확장 모듈 ABI는 후속 |
| Built-in 연산 | 성능상 필요한 공통 전처리부터 제한적으로 제공 |
| 결과 시간 필드 | 결과의 `timestampUs`는 정수 마이크로초 |
| 결과 저장 | 초기 `.pipeline.json`, 대규모 저장 포맷 미확정 |
| 2차 분석 플러그인 실행 | [Wasm 플러그인 계약 초안](analysis/wasm-plugin-contract.md) 참고. `requiresLabels` 전체와 입력 데이터 요구를 충족할 때 실행 |
| UI 모듈 배포 | 권한 및 UI 컴포넌트 인터페이스 미확정 |
| ONNX 없는 파이프라인 | `wasm-pose`로 패키지 내 자세 런타임을 실행한다. 범용 Built-in 파이프라인은 후속 검토 |
| 모바일·웹 | 플랫폼별 실제 호환성, 성능 및 배포 정책 검증 필요 |
| 실시간 입력 | 프레임 스케줄링 및 지연 목표 추가 설계 필요 |

## 17. 결론

본 프로젝트는 특정 모델을 실행하는 단일 영상 분석 도구가 아니라, 분석 방법 자체를 패키지로 정의하고 재사용할 수 있는 범용 영상 분석 런타임을 지향한다.

> Native/Platform Runtime은 실행 환경을 제공하고, Pipeline은 연산 관계를 정의하며, ONNX와 WASM은 연산을 구현하고, Schema는 결과의 의미를 정의한다.

데스크톱에서는 CLI를 통해 엔진을 독립적으로 실행하고 Electron이 확장 분석 및 시각화를 제공한다. 이후 공통 코어와 패키지 규격을 유지하면서 모바일과 웹의 실행 백엔드를 추가하는 방향으로 확장한다.

설계에서 우선 확립해야 할 계약은 **Package Spec, Pipeline Spec, WASM ABI, 분석 대상별 Schema, CLI Protocol**이다. 이러한 계약이 모델·분석 기능·시각화 기능을 독립적으로 확장할 수 있는 기반이 된다.

---

### 참고용 공식 문서

아래는 구현 및 후속 검증 시 참고할 공식 문서의 진입점이다. 이 설계서는 실제 구현, 플랫폼별 벤치마크 또는 앱 심사 정책 검증을 완료한 결과가 아니다.

- ONNX: <https://onnx.ai/>
- ONNX Runtime: <https://onnxruntime.ai/docs/>
- WebAssembly: <https://webassembly.org/>
- Wasmtime: <https://docs.wasmtime.dev/>
- Electron: <https://www.electronjs.org/docs/latest/>
- Node.js Child Process: <https://nodejs.org/api/child_process.html>
- WebCodecs: <https://developer.mozilla.org/en-US/docs/Web/API/WebCodecs_API>
