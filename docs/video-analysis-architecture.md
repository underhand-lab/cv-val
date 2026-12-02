# 영상 분석 프레임워크 아키텍처 설계서

> ONNX · WebAssembly 기반 크로스 플랫폼 영상 분석 프레임워크
>
> 문서 버전: 0.3.0 · 상태: 기존 코어에 적용하는 설계안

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

첫 도입 범위는 기존 CLI와 Electron에서 공 검출용 ONNX 파이프라인을 실행하고 기존 UI에 결과를 표시하는 것이다. 이미 지원하는 웹·모바일 분석과 Wasm v2 모델은 기존 경로를 유지한다. 새 파이프라인의 웹·모바일 호환성은 작은 시제품부터 확인한다. 실시간 카메라와 분산 실행은 후속 범위다.

## 2. 설계 원칙

| 구성 요소 | 책임 |
| --- | --- |
| Engine | 연산 단계 실행, 스케줄링 및 자원 관리 |
| Pipeline | 연산 단계의 구성 및 데이터 흐름 정의 |
| Stage | 하나의 실행 가능한 연산 단위 |
| ONNX | 컴퓨터 비전 모델 및 추론 그래프 정의 |
| WASM | 모델별 또는 사용자 정의 연산 정의 |
| Schema | 분석 데이터의 구조와 의미 정의 |
| Package | 모델, 연산 모듈 및 실행 방법 배포 |
| Extension | 1차 분석 결과를 기반으로 새로운 값 추출 |
| Visualization | 1차 또는 확장 분석 결과를 시각적으로 표현 |
| CLI / FFI / Web API | 플랫폼별 엔진 접근 인터페이스 |

**엔진은 개별 모델이나 분석 대상의 구현을 알 필요가 없어야 한다.** 단, 엔진이 지원하는 데이터 형식, 실행 유형, 연산자 및 ABI 범위 안에서만 새 패키지를 재컴파일 없이 실행할 수 있다.

모델별 매핑기는 해당 모델의 출력 규격과 분석 대상의 공통 규격에 의존한다. 확장 분석기는 공통 규격에 의존하며, 시각화 도구는 공통 규격 또는 확장 분석기의 인터페이스와 결과 규격에 의존할 수 있다. 역방향 의존성은 피한다.

## 3. 전체 아키텍처

```mermaid
flowchart TD
    V[원본 영상] --> D[Video Decoder]
    P[Analysis Package] --> L[Package Loader / Validator]
    L --> E[Pipeline Engine]
    D --> E
    E --> B[Built-in Executor]
    E --> O[ONNX Executor]
    E --> W[WASM Executor]
    B <--> M[Buffer Manager]
    O <--> M
    W <--> M
    E --> R[Primary Analysis Result]
    R --> S[(Result Storage)]
    S --> X[Extension Analysis]
    X --> Q[Secondary Analysis Result]
    S --> U[Visualization]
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

Video Decoder는 파이프라인 외부의 프레임 공급자다. 기존 플랫폼별 디코더를 재사용한다. 데스크톱은 MediaBunny 서버 디코더와 FFmpeg Wasm 폴백을, 웹·모바일은 MediaBunny와 WebCodecs를 사용한다.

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

ONNX는 새 모델의 기본 추론 형식이다. 기존 MediaPipe Pose 등 Wasm v2 패키지는 기존 ABI와 엔진으로 실행한다. ONNX Stage 요구 사항은 신규 ONNX 프로필에만 적용한다. 분석 대상과 추론 방식은 독립적으로 선언한다.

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

### 4.3 파이프라인 정의 예시

다음 JSON은 프로젝트 전용 규격의 초안이다. `$<stage-id>.<port>` 형식은 이전 Stage의 출력 포트 참조이고, `$input`은 엔진에서 제공하는 입력이다. 실제 구현에서 포트의 타입 및 이름을 검증해야 한다.

```json
{
  "version": 1,
  "stages": [
    {
      "id": "preprocess",
      "type": "wasm",
      "module": "modules/preprocess.wasm",
      "entrypoint": "process",
      "inputs": {
        "frame": "$input.frame"
      },
      "outputs": ["tensor", "transform"]
    },
    {
      "id": "detect",
      "type": "onnx",
      "model": "models/detection.onnx",
      "inputs": {
        "images": "$preprocess.tensor"
      },
      "outputs": ["output0"]
    },
    {
      "id": "postprocess",
      "type": "wasm",
      "module": "modules/postprocess.wasm",
      "entrypoint": "process",
      "inputs": {
        "detections": "$detect.output0"
      },
      "outputs": ["detections"]
    },
    {
      "id": "map",
      "type": "wasm",
      "module": "modules/mapper.wasm",
      "entrypoint": "process",
      "inputs": {
        "detections": "$postprocess.detections",
        "transform": "$preprocess.transform",
        "timestamp_us": "$input.timestamp_us"
      },
      "outputs": ["result"]
    }
  ],
  "outputs": {
    "ball": "$map.result"
  }
}
```

실제 ONNX 입력 및 출력 포트 이름(`images`, `output0`)은 해당 모델의 메타데이터와 일치해야 한다. 위 이름은 예시다.

전처리와 후처리, 매핑은 논리적으로 분리하되 데이터 복사 비용이 큰 경우 한 WASM Stage로 통합할 수 있다. 예를 들어 후처리와 매핑을 항상 별도의 WASM 인스턴스로 실행할 필요는 없다.

### 4.4 Built-in 연산

자주 사용되는 영상 연산은 `builtin` Stage로 제공할 수 있다.

```json
{
  "id": "resize",
  "type": "builtin",
  "operation": "image.resize.v1",
  "inputs": {
    "image": "$input.frame"
  },
  "params": {
    "width": 640,
    "height": 640,
    "interpolation": "bilinear"
  },
  "outputs": ["image"]
}
```

동일한 Built-in 연산은 데스크톱에서 네이티브 코드, 모바일에서 플랫폼 최적화 코드, 웹에서 WASM 또는 WebGPU 등으로 구현할 수 있다. 보간법, 좌표 규칙, 반올림 등 의미는 플랫폼 간 일치하도록 정의해야 한다.

## 5. 분석 패키지

### 5.1 구조

분석 모델과 실행 방법을 하나의 Analysis Package로 배포한다. MVP는 기존 ZIP 설치·검증 경로를 재사용하고, 명시적인 매니페스트 버전 또는 프로필로 신규 ONNX 파이프라인과 기존 Wasm v2를 구분한다. 아래 레이아웃과 필드 이름은 신규 프로필의 설계 예시다.

```text
baseball-detection.zip
├── manifest.json
├── pipeline.json
├── models/
│   └── detection.onnx
├── modules/
│   ├── preprocess.wasm
│   ├── postprocess.wasm
│   └── mapper.wasm
├── schemas/
│   └── ball.position.v1.json
├── assets/
│   └── labels.json
└── README.md
```

### 5.2 Manifest 예시

```json
{
  "id": "baseball-detection",
  "name": "Baseball Detection",
  "version": "1.0.0",
  "package_spec_version": 1,
  "engine_api_version": 1,
  "wasm_abi_version": 1,
  "pipeline": "pipeline.json",
  "requirements": {
    "runtimes": ["onnx", "wasm"],
    "wasm_features": [],
    "custom_onnx_operators": false
  },
  "targets": {
    "ball": {
      "label": "야구공",
      "schema_id": "ball.position.v1",
      "schema": "schemas/ball.position.v1.json"
    }
  }
}
```

패키지는 요구 런타임, 모델 파일, 출력 스키마와 호환성 정보를 선언한다. 설치 시 전체 자산의 경로·크기·해시를 검증한다. 실행 시에는 플랫폼 기능으로 백엔드를 먼저 결정하고 해당 경로에서 사용하는 자산만 읽고 검증한다. 실행 초기화가 실패해 호환되는 폴백이 있으면 그때 폴백 자산을 읽는다. 실제 ONNX opset, 사용 연산자, 텐서 자료형 및 WASM 기능은 엔진이 파일 내용과 대조하여 검증한다. 패키지의 선언만 신뢰하지 않는다.

#### 분석 대상 선언

`targets`의 키는 분석 대상 ID다. 패키지는 한 개 이상의 대상을 선언하고, 각 대상에 표시 이름(`label`), 버전이 포함된 결과 스키마 ID(`schema_id`), 패키지 내부 스키마 경로(`schema`)를 둔다. 파이프라인의 최종 출력 키는 이 대상 ID와 일치해야 한다. 한 패키지는 여러 대상을 출력할 수 있다.

- **기본 대상**은 `pose`, `ball`, `bat`이다. 이 ID에는 프로젝트가 정한 스키마만 사용할 수 있다. 기존 Wasm v2의 `resultType`은 같은 이름의 단일 대상으로 해석하며, 기존 결과 형식과 UI는 호환 어댑터에서 유지한다.
- **사용자 정의 대상**은 예를 들어 `club.pitching-rubber`처럼 네임스페이스가 붙은 ID를 사용한다. 패키지가 해당 스키마와 매퍼를 제공하면 엔진에서 사전 등록 없이 검증·분석·저장할 수 있다. 같은 대상 규격을 공유할 모델은 동일한 대상 ID와 스키마 ID를 선언한다.
- 스키마 ID에는 버전을 포함한다. 기본 대상은 프로젝트 스키마와 일치해야 하고, 사용자 정의 대상은 같은 스키마 ID에 서로 다른 정규화된 스키마 내용이 발견되면 설치 또는 결과 결합을 거부한다. 호환되지 않는 변경에는 새 버전을 사용한다.

예를 들어 투수판 검출 패키지는 아래 대상을 선언하고, 최종 출력으로 같은 ID의 포트를 연결한다.

```json
{
  "targets": {
    "club.pitching-rubber": {
      "label": "투수판",
      "schema_id": "club.pitching-rubber.position.v1",
      "schema": "schemas/pitching-rubber.position.v1.json"
    }
  },
  "outputs": {
    "club.pitching-rubber": "$map.result"
  }
}
```

위 예시는 매니페스트의 `targets`와 파이프라인 정의의 `outputs`를 함께 보여준다.

#### 1단계에서 구현한 계약

신규 프로필은 `schemaVersion: 3`을 사용한다. 매니페스트에 `stages`, `outputs`, `targets`, `files`를 넣으며, 스키마·ONNX·Wasm 파일은 기존 ZIP 경로 규칙에 맞춰 `assets/` 아래에 둔다. 입력 포트는 `{ "from": "$이전단계.포트", "type": "tensor" }` 형태이며, 출력 포트는 이름과 타입의 맵이다. 구현은 이 장의 앞부분에 있는 개념 예제보다 이 계약을 우선한다.

기본 스키마 ID는 `pose.joints.v1`, `ball.position.v1`, `bat.bbox.v1`이다. 신규 결과는 `schemaVersion: 1` envelope 안에 대상별 스키마 정의와 SHA-256, 순차 프레임의 `frameIndex`, `timestampUs`, 상태 및 관측 목록을 기록한다. 추론용 `inferenceTimestampMs`는 런타임에서만 사용한다. 2단계에서 기존 ZIP 설치 경로와 모델 목록에 신규 프로필을 연결했다. 설치 시 현재 설치된 패키지의 스키마와 충돌하는 버전을 거부한다. 독립 CLI 실행은 3단계에서 연결했다. Electron은 4단계에서 기존 영상 세션으로 v3를 실행하도록 연결했다. 기본 대상은 기존 오버레이와 CVValData에 반영한다. 타임라인에서 대상별 상태와 결과를 조회하고, 대상 스키마와 해시가 포함된 `.pipeline.json`을 저장할 수 있다. 이 파일은 영상과 모델 없이 다시 열 수 있다.

### 5.3 패키지 검증

- Manifest 및 Pipeline 버전 호환성 확인
- 참조 파일 존재 여부와 무결성 확인
- Stage ID 중복, 순환 참조 및 연결 오류 확인
- 모델 입력·출력 이름과 자료형 검증
- WASM ABI, import 및 지원 기능 검사
- 대상 ID 중복·예약 이름, 최종 출력과 대상 선언의 일치, 스키마 참조·버전·충돌 검증
- 외부 스키마 참조 없이 검증할 수 있는 JSON Schema 범위를 정의하고, 실행 중 각 대상 출력의 형식·크기를 검사
- 압축 해제 크기, 경로 탈출 및 파일 개수 제한
- 외부 데이터 파일을 사용하는 ONNX 모델의 경로 제한

파일 무결성 검증은 설치에 적용한다. 배포 서명과 저장소 정책은 후속 설계 대상이다.

## 6. 모델별 분석 매핑

### 6.1 역할

Mapper는 객체 추적기 자체를 의미하지 않는다. **모델에 종속적인 출력값을 분석 대상의 공통 규격으로 변환하는 연산**이다. 필요하면 필터링, 중심 계산, 좌표 복원, 복수 후보 처리 등을 포함할 수 있다.

예를 들어 원형 검출 알고리즘은 중심 좌표와 반지름을 출력하고, YOLO 계열 모델은 Bounding Box와 클래스 점수를 출력할 수 있다. 서로 다른 원시 출력을 동일한 `ball.position.v1` 규격으로 변환한다.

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

### 7.3 독립 CLI의 v3 매퍼 ABI

v3 CLI는 설치된 패키지를 `cv-val analyze --input video.mp4 --model <id>`로 선택한다. 출력 기본값은 `.pipeline.json`이다. 모델 준비와 영상 열기를 겹쳐 실행하고, 프레임을 한 장씩 워커에 전달해 표시 순서를 유지한다. 작업 취소나 시작 실패 시 워커와 영상 세션을 닫는다.

- 첫 지원 전처리는 `image.rgb-nhwc-square.v1`과 `image.rgb-nchw.v1`이다. `params.width`와 `params.height`로 크기를 지정한다. RGB를 이중선형으로 리사이즈한 float32 텐서와 `[원본 너비, 원본 높이, 입력 너비, 입력 높이, 패딩 적용 너비, 패딩 적용 높이]` float32 배열을 출력한다.
- ONNX Stage의 입출력 이름은 실제 모델 이름과 일치해야 한다. CLI의 MVP는 기존 ORT Wasm 실행기를 사용하며, Stage 사이의 텐서는 CPU float32로 전달한다.
- Wasm 매퍼는 `cvval_stage.input_size(index)`, `input_read(index, pointer, length)`를 가져올 수 있다. 인덱스는 선언된 입력 순서다. 텐서·변환은 float32 바이트, 표시 시각은 little-endian u64 마이크로초다.
- 매퍼는 `memory`, `cv_stage_process()`, `cv_stage_output_ptr()`, `cv_stage_output_len()`을 내보낸다. `process`가 0을 반환하면 UTF-8 JSON인 `{status, items}`를 읽고 대상 스키마와 대조한다. 매퍼는 작업 내에서 재사용되며 새 작업에서 초기화된다.

## 8. 분석 결과 데이터 규격

### 8.1 1차 분석 결과

1차 분석 결과는 모델의 원시 텐서가 아니라 분석 대상별 표준화된 데이터를 의미한다.

```json
{
  "schema_version": 1,
  "source": {
    "id": "video-001",
    "width": 1920,
    "height": 1080,
    "time_unit": "microsecond",
    "coordinate_system": "source_pixel_top_left"
  },
  "provenance": {
    "package_id": "baseball-detection",
    "package_version": "1.0.0",
    "engine_version": "0.1.0"
  },
  "target_schemas": {
    "ball": "ball.position.v1"
  },
  "targets": {
    "ball": [
      {
        "timestamp_us": 100000,
        "status": "detected",
        "x": 120.0,
        "y": 85.0,
        "confidence": 0.98
      },
      {
        "timestamp_us": 133333,
        "status": "not_detected",
        "x": null,
        "y": null,
        "confidence": null
      }
    ]
  }
}
```

엔진은 대상 ID와 스키마 ID를 포함해 사용자 정의 결과도 같은 외부 구조로 저장한다. 별도 모델 없이 다시 열어 검증할 수 있도록 사용자 정의 스키마 정의와 해시를 결과 파일에 포함한다. 기본 대상의 스키마는 엔진이 제공한다. 전용 시각화가 없는 대상은 대상 이름, 분석 상태와 시간별 결과를 일반 목록으로 표시한다. 오버레이나 확장 분석은 해당 대상·스키마를 지원하는 모듈이 있을 때 제공한다.

위 규격은 단일 야구공을 분석하는 예시다. 복수 객체를 지원하는 대상에서는 관측 ID 또는 지속적인 객체 ID, 한 시점에 여러 관측값을 표현하는 규칙을 정의해야 한다.

### 8.2 시간 및 좌표 규칙

- 결과 시각은 디코더 PTS와 time base를 기준으로 재생 타임라인에 정규화한 정수 마이크로초 `timestamp_us`다. 런타임이 밀리초나 엄격히 증가하는 시각을 요구하면 별도 입력값으로 변환한다. 런타임에 전달한 보정 시각으로 결과의 원본 표시 시각을 덮어쓰지 않는다.
- 프레임 인덱스는 보조 식별자로 사용할 수 있지만 시간의 대체값으로 사용하지 않는다. 가변 프레임레이트 영상도 고려한다.
- 외부 API에서 `sec`가 필요하면 `timestamp_us / 1_000_000`으로 변환한다. 서로 불일치하는 시간 필드를 중복 저장하지 않는다.
- 기본 좌표는 원본 표시 영상의 좌측 상단을 원점으로 하는 픽셀 좌표로 정의한다. 회전 메타데이터, 종횡비 및 크롭 적용 기준도 명시한다.
- 미검출과 미처리 프레임, 모델 추정값을 구분한다. 미검출을 좌표 `(0, 0)`으로 표시하지 않는다.
- 신뢰도는 선택 필드로 두고 모델별 산출 의미를 기록한다. 서로 다른 모델의 confidence를 동일한 확률로 간주하지 않는다.
- 재현성을 위해 패키지 및 모델 해시, 전처리 설정, 실행 백엔드, 영상 식별 정보 등을 필요에 따라 저장한다.

### 8.3 저장 형식

초기 버전은 JSON 결과 파일을 사용한다. 대규모 영상 분석에서는 전체 결과를 메모리에 유지하지 않도록 스트리밍 저장을 제공하고, NDJSON 또는 인덱스 가능한 바이너리/데이터베이스 형식 도입을 검토한다.

저장 형식과 논리 스키마는 분리한다. 저장 형식이 바뀌어도 Extension과 Visualization이 사용하는 데이터 인터페이스는 유지하도록 한다.

## 9. 확장 분석 및 시각화

### 9.1 확장 분석

Extension은 1차 분석 결과에서 분석 목적에 맞는 새로운 데이터를 추출하는 모듈이다. 모델 추론을 반복하지 않는 것을 기본으로 한다.

| 확장 분석 | 요구 분석 대상 | 결과 예 |
| --- | --- | --- |
| Baseball Trajectory | `ball` | 이동 궤적 |
| Baseball Speed | `ball` | 시간별 이동 속도 |
| Player Motion | `player` | 자세 변화 및 관절 각도 |
| Hit Timing | `ball`, `bat` | 타격 시점 후보 |

Extension은 단일 분석 대상에만 고정하지 않고 필요한 대상 및 스키마를 선언할 수 있도록 한다.

```json
{
  "id": "baseball-speed",
  "version": "1.0.0",
  "extension_api_version": 1,
  "runtime": "wasm",
  "module": "analyzer.wasm",
  "requires": {
    "ball": "ball.position.v1"
  },
  "output_schema": "baseball.speed.v1"
}
```

위 확장 분석 패키지 규격은 제안이다. 확장 분석에 WASM을 적용하면 데스크톱, 웹 등에서 동일한 모듈을 재사용할 수 있다. 실행 위치는 Engine 또는 UI의 Worker 등에서 선택할 수 있다.

실제 투구 속도(km/h)를 얻으려면 영상 좌표뿐 아니라 카메라 보정, 실제 거리 또는 3차원 복원 등 추가 정보가 필요하다. 해당 정보가 없다면 픽셀/초 단위로 표현하거나 계산 불가 상태를 반환한다.

### 9.2 시각화

Visualization은 1차 분석 결과와 확장 분석 결과를 모두 사용할 수 있다. 필요하다면 특정 Extension을 직접 호출하거나 해당 Extension의 존재를 요구해도 된다.

```mermaid
flowchart TD
    R[Primary Analysis Result] --> P[Position Overlay]
    R --> S[Speed Extension]
    R --> T[Trajectory Extension]
    S --> C[Speed Chart]
    T --> V[Trajectory View]
    R --> V
```

허용되는 의존 방향(사용자 → 의존 대상):

- Visualization → Primary Result Schema
- Visualization → Extension API / Output Schema
- Extension → Primary Result Schema
- Model Mapper → 모델 출력 규격 / Primary Result Schema

반대로 Extension이 특정 UI에 의존하거나 Engine이 특정 Extension 및 Visualization에 의존하는 구조는 피한다.

동일한 분석 결과를 여러 Extension에서 재사용하고, 분석 결과의 해시와 확장 모듈 버전·설정 등을 키로 계산 결과를 캐시할 수 있다.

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

아래는 장기 외부 CLI 계약을 설명하는 예시다. MVP는 현재 `cv-val` 명령과 Electron IPC를 사용한다.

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
| 영상 디코더 | MediaBunny 서버 / FFmpeg Wasm 폴백 | MediaBunny / WebCodecs | MediaBunny / WebCodecs |
| 신규 ONNX 추론 | ONNX Runtime Native | WebView에서 실행 가능 여부 검증. 네이티브 연동은 후속 | ONNX Runtime Web 호환성 검증 |
| WASM | Wasmtime 등 | 플랫폼 호환 실행기 | 브라우저 WebAssembly |
| UI | Electron | 네이티브 UI 또는 WebView | Web App |

패키지 규격과 엔진 코어의 상당 부분을 공유하는 것이 목표다. 플랫폼별 실행기까지 동일한 바이너리나 코드로 구현된다는 의미는 아니다.

### 11.2 플랫폼별 제약

- Desktop: OS/CPU별 CLI와 런타임 라이브러리 패키징, GPU 가속 백엔드 관리가 필요하다.
- Android: 네이티브 라이브러리와 앱 바인딩, 메모리 및 배터리 사용량을 검증한다.
- iOS: WASM JIT 사용 가능성을 전제하지 않고 인터프리터 또는 앱에 포함 가능한 실행 방식을 검토한다. 외부 다운로드 코드 관련 앱 심사 및 배포 정책은 출시 전 별도로 확인한다.
- Web: ORT Web 지원 연산자, WebGPU, WebCodecs 및 코덱 지원 여부를 검증한다. WASM 스레딩 사용 시 브라우저의 cross-origin isolation 등 필요한 조건을 확인한다. Worker에서 연산을 수행한다.

5단계에서 웹·Capacitor의 JS 코어에 v3 실행을 연결했다. CLI와 전처리·ONNX 포트 검사·Wasm 매퍼를 공유한다. 브라우저 워커는 단일 스레드 ONNX Runtime Web WASM 제공자를 사용하며, 기존 WebCodecs 영상 세션에서 표시 순서대로 프레임을 받는다. 웹 빌드는 모듈 워커를, Capacitor 앱은 필요할 때 로드하는 인라인 워커를 사용한다. iOS 실기 호환성은 추가 확인이 필요하며 Android 실기 지원은 후순위다.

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

TypeScript 인터페이스는 UI 측의 개념적 계약이다. Desktop은 CLI/IPC, Mobile과 Web은 현재 JS 코어와 Worker를 사용하며, 모바일 네이티브 브리지는 후속 선택지다. 대형 결과 전체를 반드시 한 번에 반환할 필요는 없으며 `AnalysisResultRef`를 통해 필요한 구간만 조회할 수 있게 확장한다.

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

아래 트리는 장기적인 책임 구분 예시다. MVP는 현재 TypeScript 코어, CLI, Electron 및 브라우저 워커에 기능을 추가한다. Rust 이관은 별도 결정 사항이다.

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
| 2. CLI MVP | 영상 디코딩, ONNX 실행, WASM Stage, 결과 저장 | 단일 영상에서 baseball 위치 데이터 추출 |
| 3. 교체 가능성 검증 | 다른 ONNX 공 검출 모델과 전용 Mapper 추가 | 같은 영상에서 엔진·UI 수정 없이 동일 공통 스키마 출력. 첫 결과 시간, 처리량, 메모리, 정확도 기록 |
| 4. Electron UI | CLI 연동, 진행률, 취소, 영상 오버레이 | 결과와 영상 타임라인 동기화 |
| 5. 확장 분석 | 궤적, 픽셀 속도, 전용 시각화 | 원본 모델 재추론 없이 추가 값 산출 |
| 6. 최적화 및 안정화 | 버퍼 재사용, 프로파일링, 보안 및 오류 처리 | 벤치마크와 실패·취소 테스트 통과 |
| 7. 플랫폼 이식 | Web Backend, Mobile Backend | 동일 패키지의 플랫폼별 호환성 검증 |

### 15.1 초기 검증 시나리오

1. 야구공 검출 ONNX 모델과 WASM 매핑기를 포함한 패키지를 작성한다.
2. CLI에서 영상 파일을 분석하고 `ball.position.v1` 결과를 생성한다.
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
- 향후 모바일 및 웹 환경으로의 이식을 고려한다.

### 16.2 추가 제안 및 검토 사항

| 항목 | 현재 제안 / 미결정 내용 |
| --- | --- |
| 구현 언어 | 기존 TypeScript 코어에서 시작. Rust 이관은 후속 검토 |
| 패키지 컨테이너 | 기존 ZIP 유지. 신규 프로필의 세부 명세 확정 필요 |
| 파이프라인 | 순차 Stage로 시작. 분기·결합 요구가 생기면 DAG 확장 |
| WASM 런타임 / ABI | Core WASM 중심, 실제 런타임 및 host API 미확정 |
| Built-in 연산 | 성능상 필요한 공통 전처리부터 제한적으로 제공 |
| 결과 시간 필드 | 정수 `timestamp_us` 권장, `sec`는 변환 API 제공 |
| 결과 저장 | 초기 JSON, 대규모 저장 포맷 미확정 |
| Extension 실행 | WASM 재사용 권장, CLI와 UI 실행 위치는 선택 가능 |
| Visualization 플러그인 | 배포 규격, 권한 및 UI 컴포넌트 인터페이스 미확정 |
| ONNX 없는 파이프라인 | 기존 Wasm v2 실행 유지. 신규 범용 Built-in 파이프라인은 후속 검토 |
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
