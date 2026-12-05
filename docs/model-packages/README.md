# v3 모델 패키지

CLI·Electron·웹·모바일의 분석 패키지는 `schemaVersion: 3`을 사용합니다. CLI와 Electron은 폴더 또는 ZIP을, 웹과 모바일은 ZIP을 가져옵니다. 기존 v1·v2 설치본은 활성 목록에서 제외됩니다. 같은 ID로 v3를 설치하면 검증 후 기존 설치본을 교체합니다.

## 배포

| 플랫폼 | 기본 제공 모델 |
| --- | --- |
| CLI·Electron | MediaPipe Pose Lite·Full·Heavy, YOLO11 n/s/m/l/x 공·배트 모델 13종을 번들에 포함 |
| 웹 | 기본 모델 13종을 선택기에 표시. 앱과 함께 제공하거나 `VITE_WEB_MODEL_BASE_URL`의 자산을 사용 |
| 모바일 | Pose Lite를 앱에 포함. 같은 빌드 환경 변수로 나머지 기본 모델을 카탈로그에 제공 |

기본 패키지는 `public/external/models/v3/<ID>/`에 있습니다. 검증된 설치본은 동일한 ID의 기본 모델보다 우선합니다.

## 만들기와 설치

ZIP 루트에 UTF-8 `manifest.json`을 두고 `assets/`에 모델, Wasm 및 대상 스키마를 넣습니다. 매니페스트의 `files`에 각 파일의 바이트 수와 SHA-256을 기록합니다. [매니페스트 예시와 실행 규격](../video-analysis-architecture.md#5-분석-패키지)을 참고하세요.

```bash
npm run cli -- models --add-model ./my-pipeline.zip --json
npm run cli -- analyze --input ./sample.mp4 --model my-pipeline --json
```

앱에서는 **모델 관리**에서 설치하고 **새 분석**의 **분석 대상**에서 `targets`에 선언된 대상(예: `pose`, `ball`, `bat`)을 선택합니다. 선택한 대상을 제공하는 v3 패키지만 모델 목록에 표시합니다. 지원 실행 방식은 v3 pipeline입니다. 패키지를 추가하면 새 대상과 해당 대상의 패키지가 목록에 동적으로 나타납니다. v1·v2 패키지는 지원하지 않습니다. `.pipeline.json`을 저장하면 모델 없이 다시 열 수 있습니다. 결과 라벨은 v3 결과의 `targets` 키입니다.

분석 결과 라벨은 매니페스트와 결과의 `targets` 키입니다. 2차 분석 플러그인은 `requiresLabels`와 입력 target 스키마를 선언하고, 해당 target이 있는 결과에만 실행됩니다. 자세한 내용은 [Wasm 플러그인 계약 초안](../analysis/wasm-plugin-contract.md)을 참고하세요.

## SVG 아이콘

`manifest.json`에 선택 필드 `"icon": "assets/icon.svg"`를 추가할 수 있습니다. 아이콘은 최대 64 KiB이며, `files`에 경로·크기·SHA-256을 함께 기록합니다. 앱은 검증한 SVG를 이미지로 표시합니다. 아이콘을 생략한 기존 v3 패키지는 계속 설치할 수 있으며 즐겨찾기에는 기본 아이콘을 표시합니다.

## 기존 v3 사용자 패키지 갱신

현재 실행기는 이전 v3의 `builtin`과 `wasm-pose` 단계를 지원하지 않습니다. 기존 설치본도 해당 단계를 포함하면 분석할 수 없으므로 원본 패키지를 보관한 뒤 새 패키지를 제작하고 설치하세요. v1·v2 외부 패키지는 v3로 다시 제작해야 합니다. 기존 저장 결과를 패키지 형식으로 변환할 필요는 없습니다.

1. `manifest.json`의 `stages`를 확인합니다. `builtin` 전처리는 같은 입력·출력과 좌표 변환을 구현하는 `wasm` 단계로 교체합니다. 프레임은 little-endian u32 너비·높이 뒤에 RGB 바이트가 오며, 텐서와 변환 출력은 [실행기](../../backend/javascript/models/pipeline/binary-stage.ts)의 바이너리 형식을 따릅니다. ONNX 포트와 매퍼의 입력 연결을 유지합니다.
2. `wasm-pose`는 패키지 내부 엔진과 브리지가 관측 결과를 직접 생성하도록 수정하고 `wasm-backend`로 교체합니다. 브리지와 내부 매니페스트는 [기존 Wasm ABI](wasm-abi.md)와 [기본 패키지 구현](../../scripts/model-packages/pose-wasm-bridge.c)을 참고합니다. 이름만 바꾸면 호환되지 않습니다.
3. 추가·수정한 자산과 내부 매니페스트의 크기·SHA-256을 내부 및 외부 `files`에 반영하고, 대상 스키마와 결과 포트를 확인합니다. 버전을 갱신하고 ZIP 루트에 매니페스트와 자산을 넣습니다. 같은 ID로 설치하면 검증 후 설치본을 교체합니다. 테스트 영상으로 설치·분석·결과 재열기를 확인하세요.

기본 모델 전용 `update-yolo-preprocess.py`와 `update-pose-backend.py`는 특정 모델 구조와 별도로 준비한 Wasm을 전제로 하며 일반 사용자 패키지 자동 변환기가 아닙니다. 네이티브 실행의 현재 구조 제한과 검증 상태는 [계약 점검](../analysis/backend-contract-audit.md)을 참고하세요.

## 원격 카탈로그

웹과 모바일은 `VITE_MODEL_CATALOG_URL`, Electron은 `CVVAL_MODEL_CATALOG_URL`로 HTTPS 카탈로그를 지정합니다. 각 배열 항목은 `schemaVersion: 3`, `id`, `version`, `label`, `size`, `sha256`, `url`을 선언합니다. `size`와 `sha256`은 ZIP 전체의 값이며 상대 URL은 카탈로그 주소를 기준으로 해석합니다. 브라우저와 WebView에서 다운로드할 수 있도록 서버에서 CORS를 구성합니다.

v3 자세 패키지의 내부 런타임은 [기존 Wasm 실행 ABI](wasm-abi.md)를 사용합니다. [플랫폼 검증 결과](../video-analysis-validation.md)에서 검증 범위를 확인할 수 있습니다.
