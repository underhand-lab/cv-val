# 모델 패키지 v1

공통 Wasm 패키지의 신규 규격과 제작 예시는 [Wasm 패키지 문서](wasm-abi.md)를 참고한다. CLI 및 웹 설치기는 v1과 v2를 지원한다. 아래 내용은 v1 기준이다.

모델 패키지는 하나의 모델과 버전을 담는 디렉터리다. 배포할 때는 디렉터리의 내용을 ZIP 루트에 넣는다. 같은 형식을 Electron, Capacitor 모바일, 웹에서 사용한다.

```text
manifest.json
assets/
  model.json
  group1-shard1of3.bin
  group1-shard2of3.bin
  group1-shard3of3.bin
```

## 매니페스트

[JSON Schema](manifest.schema.json)가 필드와 값의 형식을 정의한다.

| 필드 | 의미 |
| --- | --- |
| `schemaVersion` | 패키지 형식 버전. 현재 1 |
| `id`, `version` | 모델의 고정 ID와 배포 버전. ID는 소문자, 숫자, 하이픈으로 구성하고 버전은 `major.minor.patch` 형식을 사용한다. |
| `label` | 모델 선택기에 표시할 이름 |
| `resultType` | 기존 결과 형식 `ball`, `bat`, `pose` 중 하나 |
| `adapter.id`, `adapter.apiVersion` | 앱에 등록된 어댑터와 그 계약 버전 |
| `entrypoint` | 어댑터가 읽는 시작 자산. TF.js는 모델 JSON, MediaPipe는 `.task` 파일 |
| `files` | 모든 자산의 패키지 상대 경로, 압축 해제 후 바이트 수, 소문자 SHA-256 |

어댑터 ID로 앱이 제공하는 JavaScript/TypeScript 구현을 선택한다. 런타임과 모델별 전·후처리 규칙은 어댑터가 정한다. TF.js는 모델 JSON에 선언된 가중치 조각을 상대 경로에서 읽는다. MediaPipe의 공용 WASM 런타임은 앱이 공급한다.

## ZIP 설치 계약

- 루트에 UTF-8 `manifest.json` 하나를 둔다. 자산의 경로는 `assets/`로 시작하고 구분자는 `/`를 사용한다. ZIP은 Stored 또는 Deflate 방식의 일반 파일을 사용한다.
- 매니페스트에 등록된 자산과 실제 파일은 일대일로 대응한다. `entrypoint`와 TF.js 모델의 가중치 참조도 등록된 파일로 해석되어야 한다. 빈 디렉터리 항목은 생략할 수 있다.
- 설치기는 중복 항목, 파일·디렉터리 충돌, 심볼릭 링크, 암호화 항목, 절대·상위 경로, Windows 예약 장치명과 마침표로 끝나는 경로 구성 요소를 거부한다. 모델 ID를 디렉터리 이름으로 쓸 때도 예약 장치명을 검사한다. 패키지의 실행 코드는 허용 목록에 들어가지 않는다.
- 설치기는 지원하는 어댑터·API 버전과 결과 유형의 조합을 확인한다. 임시 영역에 쓰면서 파일별 크기와 해시를 검증하고 압축 해제 총량을 제한한다. 검증을 마친 버전만 설치 목록에 공개한다.
- 파일 해시는 손상 검사용이다. 카탈로그에서 배포 파일을 확인할 때는 신뢰하는 카탈로그가 제공하는 ZIP 해시를 사용한다.

## 기본 모델과 배포

저장소에 포함된 모델 15개를 모두 기본 모델로 관리한다. YOLO11 공 검출 5종, YOLO11 배트 세그멘테이션 5종, MediaPipe Pose Landmarker 3종, YOLO26n, EfficientDet Lite0가 해당한다. YOLO26n과 EfficientDet Lite0의 분석 선택기 노출은 앱 어댑터 연결을 확인한 뒤 결정한다.

아래 표는 패키지 형식을 검증한 예제 3종의 측정값이다.

| 모델 | 결과 유형 | 자산 합계 | 예제 ZIP |
| --- | --- | ---: | ---: |
| [YOLO11n Ball](examples/yolo11n-ball.json) | 공 | 10.45 MiB | 9.28 MiB |
| [YOLO11n Bat](examples/yolo11n-bat.json) | 배트 | 11.44 MiB | 10.15 MiB |
| [MediaPipe Pose Lite](examples/mediapipe-pose-lite.json) | 자세 | 5.51 MiB | 4.73 MiB |
| 합계 | | 27.39 MiB | 24.15 MiB |

크기는 저장소의 실제 가중치와 Deflate ZIP으로 측정했다. 기존 MediaPipe 공용 WASM 디렉터리 33.07 MiB는 위 합계에서 별도로 계산했다.

- **Electron**은 기본 모델 자산을 번들에 포함한다. 연결된 모델은 오프라인으로 실행할 수 있다.
- **모바일**은 Pose Lite와 공용 런타임을 번들에 포함해 첫 실행 오프라인 자세 분석을 제공한다. 나머지 기본 모델은 필요할 때 내려받고, 설치 후에는 오프라인으로 사용한다.
- **웹**은 전체 기본 모델을 카탈로그에 등록하고, 실행 가능한 모델은 처음 선택할 때 다운로드한다. 설치 뒤에는 저장된 가중치를 재사용한다. 오프라인 실행에는 앱과 해당 런타임도 로드할 수 있어야 한다.

이 문서는 이후 설치기가 구현할 계약과 기본 배포 계획을 정의한다.

## Electron에서 설치

분석 화면의 **모델 관리**에서 패키지 폴더나 ZIP을 가져올 수 있다. 설치 저장소는 Electron 앱 데이터 폴더의 `models/`다. 같은 ID로 다시 설치하면 검증이 끝난 버전이 선택기에 표시된다. 실행 중인 분석이 사용 중인 사본은 작업 종료 후 정리된다. 번들에도 같은 모델 ID가 있으면 설치본을 제거한 뒤 번들 모델을 다시 선택할 수 있다.

배포자가 앱 실행 환경에 `CVVAL_MODEL_CATALOG_URL`을 지정하면 모델 관리 화면에서 해당 HTTPS 카탈로그를 읽는다. 카탈로그는 다음 형식의 배열이며, 상대 ZIP URL은 카탈로그 주소를 기준으로 해석한다.

```json
[
  {
    "id": "yolo11n-ball",
    "version": "1.0.0",
    "label": "YOLO11n Ball",
    "size": 9728368,
    "sha256": "<ZIP 파일의 SHA-256>",
    "url": "yolo11n-ball-1.0.0.zip"
  }
]
```

`size`는 ZIP의 바이트 수다. 카탈로그 다운로드는 ZIP의 크기 및 해시와 패키지 내부의 모델 ID·버전을 확인한 뒤 로컬 가져오기와 같은 검증을 거친다. Electron 설치기는 ZIP과 압축 해제 합계에 각각 512 MiB 상한을 적용하며 매니페스트는 256 KiB까지 읽는다.

## 웹과 모바일에서 설치

**모델 관리**의 카탈로그에 기본 모델 15종을 표시한다. 어댑터가 연결된 13종은 선택하거나 직접 다운로드할 수 있다. 추가 모델은 ZIP을 가져오거나 `VITE_MODEL_CATALOG_URL`로 지정한 HTTPS 카탈로그에서 설치한다. 카탈로그 서버와 ZIP 서버는 브라우저 및 모바일 WebView의 요청을 허용해야 한다.

- **웹**은 설치 목록을 IndexedDB에 기록하고 모델 파일을 OPFS에 저장한다. OPFS 파일 쓰기 또는 탭 간 잠금을 사용할 수 없는 환경에서는 IndexedDB Blob 저장소를 사용한다. 모델 파일 설치와 별개로 오프라인에서 실행하려면 앱 화면과 추론 런타임도 로드할 수 있어야 한다.
- **모바일**은 처음 실행할 때 번들의 MediaPipe Pose Lite를 iOS의 `LibraryNoCloud` 또는 Android의 `Data`에 복사한다. 공용 MediaPipe 런타임은 앱에 포함된다. 나머지 기본 가중치는 선택 시 내려받으며, 파일 크기와 해시를 확인하면서 앱 데이터 영역에 조각 단위로 쓴다. 설치 목록은 앱 WebView의 IndexedDB에 기록한다.

웹·모바일 기본 모델은 앱이 제공하는 SHA-256 매니페스트에 따라 원본 파일을 검증한다. 모바일 기본 다운로드 주소는 `VITE_WEB_MODEL_BASE_URL`로 변경할 수 있으며 값이 없으면 모델 자산이 포함된 Git 리비전의 주소를 사용한다. 모델 가중치를 갱신할 때는 매니페스트와 해당 다운로드 리비전도 함께 갱신한다.

## 모델 상태와 설치 취소

관리 화면에서 번들 제공, 설치됨, 다운로드 가능, 어댑터 연결 대기 상태와 모델 크기를 확인할 수 있다. 설치 단계에서는 전송량이 표시된다. 다운로드 또는 압축 해제 중 취소하면 임시 파일을 정리하고 이전 설치를 유지한다. 설치 정보 저장이 시작되면 그 버전의 공개까지 마친다.

## ONNX 공 검출 어댑터

[`onnx-yolo11-ball` 예제 매니페스트](examples/yolo11n-ball-onnx.json)는 자체 포함 ONNX 파일 하나를 사용한다. 입력은 FP32 NHWC `[1,640,640,3]`, 출력은 FP32 `[1,84,8400]`이어야 한다. 이 출력 계약은 변환한 YOLO11n 모델을 대상으로 한다.

ONNX 파일을 매니페스트에 지정한 `assets/yolo11n-ball.onnx`에 넣고 ZIP으로 설치한다. 추론은 앱에 포함된 ONNX Runtime Web의 CPU Wasm 백엔드에서 실행하며, 전·후처리와 결과 데이터는 기존 공 검출 경로를 사용한다. ONNX 모델 파일은 사용자가 설치한 패키지에서 읽는다.

새 모델 어댑터를 구현할 때는 [분석 엔진 추가 가이드](analysis-engines.md)의 유형별 결과 계약과 검증 절차를 참고한다.

## 기본 v2 모델 배포

동등성 검증을 마친 모델은 ZIP을 풀어 `public/external/models/v2/<기본 모델 ID>/`에
`manifest.json`과 `assets/`를 배치한다. 매니페스트의 ID와 결과 유형은 기존 기본 모델과
일치해야 한다. 사용자 설치본이 있으면 해당 모델이 우선한다. 기본 v2 매니페스트가 없으면
기존 어댑터를 사용한다.

CLI와 Electron은 기본 자산 트리에서 패키지를 읽는다. 웹은 빌드 시 소스 트리의 매니페스트를
포함하고, 원격 모델 URL이 있는 배포에서는 같은 경로의 자산을 그 URL에서 읽는다. 모바일은
기존 기본 자산 정책에 따라 MediaPipe Pose Lite 패키지만 포함한다. Android 실행 검증은 후순위다.

기본 모델 사이에서 같은 엔진을 공유할 때는 `v2/shared-engines.json`에 엔진의 SHA-256을
등록하고 `v2/engines/<SHA-256>.wasm`에 한 사본을 둔다. 설치용 ZIP을 만들 때는 매니페스트에
선언된 패키지 내부 경로에 엔진을 포함한다.

### MediaPipe Pose Lite CPU 후보

저장소 루트에서 아래 명령으로 검증용 패키지를 생성한다. MediaPipe는 v0.10.32,
Emscripten은 4.0.6으로 고정하며, 빌드 결과는 `out/pose-wasm-probe/package-cpu`에 생성된다.

```sh
bash scripts/model-packages/build-pose-wasm-probe.sh --engine
bash scripts/model-packages/build-pose-wasm-package.sh
```

CPU 후보는 기존 Lite `.task`와 브리지·엔진 Wasm을 포함한다. CLI, Electron, Chrome, iOS
시뮬레이터에서 같은 ZIP과 H.264 영상으로 검증했다. 엔진 빌드는 고정된 소스에서 고지를
`pose-engine-notices/`로 내보낸다. 패키지 빌드는 이 고지를 `assets/licenses/`에 넣고
매니페스트에 파일별 SHA-256을 기록한다. MediaPipe 소스 및 가중치의 조건은
[MediaPipe 소스 라이선스](https://github.com/google-ai-edge/mediapipe/blob/v0.10.32/LICENSE)와
[BlazePose 모델 카드](https://developers.google.com/ml-kit/images/vision/pose-detection/pose_model_card.pdf)를 참조한다.

### MediaPipe Pose Lite CPU·WebGL 패키지

CPU 엔진과 고지를 위 명령으로 만든 뒤 WebGL 엔진을 빌드한다.
저장소 루트에서 Python 3, Node.js, Docker로 실행한다.

```sh
bash scripts/model-packages/build-pose-webgl-engine.sh
bash scripts/model-packages/build-pose-wasm-package.sh \
  out/pose-wasm-probe/pose-engine.wasm out/pose-wasm-probe/package-dual \
  out/pose-wasm-probe/pose-engine-notices lite \
  out/pose-wasm-probe/webgl-engine/pose-webgl-engine.wasm out/pose-wasm-probe/webgl-engine/atlas
(cd out/pose-wasm-probe/package-dual && zip -qrD ../pose-lite-dual-v2.zip manifest.json assets)
```

WebGL 엔진은 Lite `.task`의 두 TFLite 그래프에서 실행 순서와 RGBA32F 상수를 생성한다.
Chrome 워커에서 WebGL2를 사용할 수 있으면 GPU 엔진을 선택한다. macOS CLI의 Node
워커는 번들된 CGL 호스트로 같은 GPU 엔진을 실행할 수 있다. GPU 호스트가 없거나
컨텍스트를 열 수 없는 환경에서는 CPU 엔진을 사용한다.
모바일 기본 번들에는 Lite가 포함된다. 웹의 Full·Heavy 기본 모델도 각 CPU·WebGL v2
엔진을 포함한다. WebGL 엔진 빌드의 두 번째 인자로 `full` 또는 `heavy`를 지정해 해당
변형을 빌드할 수 있다. YOLO는 기존 실행기를 사용한다.
