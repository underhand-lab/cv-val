# CV-Val

**컴퓨터(PC)**

![투구 영상을 자세 분석한 화면. 왼쪽에 관절을 겹쳐 그린 영상, 오른쪽에 3D 자세와 각도 그래프가 있다 (PC)](docs/guide/images/overview-pc.jpg)

| 태블릿 | 모바일 |
| :---: | :---: |
| ![투구 영상을 자세 분석한 화면. 왼쪽에 관절을 겹쳐 그린 영상, 오른쪽에 3D 자세와 각도 그래프가 있다 (태블릿)](docs/guide/images/overview-tablet.jpg) | ![투구 영상을 자세 분석한 화면. 왼쪽에 관절을 겹쳐 그린 영상, 오른쪽에 3D 자세와 각도 그래프가 있다 (모바일)](docs/guide/images/overview-mobile.jpg) |

CV-Val은 야구 영상에서 자세, 공, 배트 움직임을 추출하고 검증하기 위한 컴퓨터 비전 분석 도구입니다. 하나의 React/TypeScript 코드베이스로 웹, Electron 데스크톱, Capacitor 모바일 빌드를 지원하며, 분석 결과를 패널형 대시보드에서 영상, 그래프, 테이블, 편집 도구로 확인하는 것을 목표로 합니다.

[사용 설명서](https://underhand-lab.github.io/cv-val/) · [웹 앱](https://underhand-lab.github.io/cv-val/app/)

## 주요 기능

* 자세 분석: MediaPipe Pose 모델을 사용해 관절 각도, 각속도, 속도, 높이, GRF 관련 지표를 계산합니다.
* 공 추적: YOLO 기반 모델로 야구공 위치를 추적하고 궤적 데이터를 분석합니다.
* 배트 추적: YOLO segmentation 모델로 배트 후보와 궤적을 다룹니다.
* 패널 대시보드: Video, Pose 3D, Graph, Table, EditTrackBall, EditTrackBat 모듈을 추가하고 재배치할 수 있습니다.
* 데이터 파일 처리: `.cvp`, `.cvbl`, `.cvbt`, `.cvval` 분석 데이터와 주요 비디오 파일을 불러오고 저장합니다.
* 런타임 모델 로딩: `public/external/models` 아래의 MediaPipe, YOLO 모델 파일을 브라우저/Electron 런타임에서 사용합니다.
* 플랫폼 브리지: 웹, Electron, 모바일 환경별 파일 처리와 내비게이션 차이를 브리지 계층으로 흡수합니다.

## 잠정 사양

2026년 12월 기준의 잠정 사양입니다. Apple A18 Pro(6코어, 메모리 8GB)에서 측정한 결과와 빌드 설정을 바탕으로 정했습니다. Windows 사양과 권장 CPU·메모리는 추정값이며, 실제 기기에서 측정한 뒤 바뀔 수 있습니다.

| 데스크톱 | 최소 | 권장 |
| --- | --- | --- |
| 운영체제 | macOS 14(Apple Silicon), Windows 10 64비트 | 최신 macOS, Windows 11 |
| CPU | Apple Silicon 또는 x64 4코어 | Apple Silicon M 시리즈 또는 최근 x64 8코어 |
| 메모리 | 8GB | 16GB |
| 저장 공간 | SSD 여유 12GB | SSD 여유 25GB |

GPU는 없어도 됩니다. 저장 공간에는 앱(약 2.4GB)과 영상 임시 저장(영상당 최대 8GiB, 전체 최대 16GiB)이 포함됩니다.

모바일 앱은 iOS 15 이상, Android 7.0 이상에 설치할 수 있습니다. 실제 기기의 분석 성능은 아직 측정하지 않았습니다.

1080p 영상 41프레임을 CPU로 분석한 시간과 분석 프로세스의 최대 메모리입니다. 시간에는 모델 준비가 포함됩니다.

| 모델 | 시간 | 최대 메모리 |
| --- | ---: | ---: |
| 자세 Lite | 1.4초 | 132MB |
| 자세 Heavy | 2.5초 | 320MB |
| 공 YOLO11n | 1.7초 | 377MB |
| 공 YOLO11m | 5.9초 | 614MB |
| 공 YOLO11x | 19.8초 | 928MB |

분석이 느리면 이름에 `n`이 붙은 작은 모델이나 자세 Lite를 사용하세요.

## 기술 스택과 실행 계층

### Backend

* **Rust:** `backend/rust/native`의 영상 디코딩(FFmpeg), ONNX 추론, v3 실행기, 모델 저장소, CLI 및 Electron 서비스
* **JavaScript/TypeScript:** `backend/javascript/models/pipeline`의 웹·모바일 순차 실행기와 Wasm 단계, `backend/javascript/packages/cv-val/core`의 공유 분석 계약

### Frontend

* **Desktop:** React 19, Vite, Electron. Electron IPC를 통해 Rust 서비스를 호출합니다.
* **Mobile:** Capacitor iOS/Android WebView에서 공용 React UI와 브라우저 실행 코어를 사용합니다. Android는 후순위 지원 대상입니다.
* **Web:** React 19와 Vite 기반 브라우저 앱입니다. 분석은 WebGPU → WebGL → WASM 순서로 실행합니다.
* 공용 UI/도구: Chart.js, Three.js, React Resizable Panels, React Grid Layout, Mediabunny, i18next

## 프로젝트 구조와 플랫폼 소유권

```text
backend/
  rust/native/                            # Rust CLI/service, FFmpeg·ONNX 실행기
  javascript/models/pipeline/             # JS 순차 파이프라인과 Wasm 단계
  javascript/packages/cv-val/core/        # JS 분석 데이터·계약
  javascript/packages/cv-val/cli/         # JS CLI/worker 어댑터

frontend/
  shared/src/                             # React 시작점과 앱 라우팅
  shared/apps/                            # 기능·화면·모델 UI·공용 브리지
  shared/packages/cv-val-ui/gui/            # 분석 UI와 브라우저 어댑터
  shared/shared/                          # 공용 UI·서비스·유틸리티
  desktop/electron/                       # Electron main/preload·IPC
  desktop/navigation/                     # Desktop 전용 UI
  mobile/capacitor.config.ts              # Capacitor 설정
  mobile/ios/, mobile/android/            # Capacitor 네이티브 프로젝트
  mobile/navigation/                      # Mobile 전용 UI
  web/                                    # Web 전용 UI

capacitor.config.ts                      # Mobile 설정 파일로 연결하는 루트 shim
vite.config.ts, electron.vite.config.ts # 저장소 루트 빌드 진입점

public/
  external/models/      # 런타임 CV 모델 파일
  guide/                # 기능별 Markdown 가이드
```

백엔드와 프론트엔드 패키지를 각 최상위 디렉터리 아래에 둡니다. 공용 프론트엔드는 `frontend/shared`, 플랫폼 전용 코드는 Desktop/Mobile/Web 하위에 둡니다. 모바일 Capacitor 프로젝트와 설정은 `frontend/mobile`에 있습니다.

상세한 책임 분리는 [아키텍처](ARCHITECTURE.md), 제품 디자인 원칙은 [공통 디자인 기준](docs/design-system/README.md), 프론트엔드 UI 구현은 [프론트엔드 디자인 시스템](frontend/docs/design-system/README.md), 진행 기록은 [브랜치별 작업 기록](working/README.md)을 참고하세요.

## 실행 방법

```bash
npm install
npm run dev
```

Electron 개발 모드:

```bash
npm run dev:electron
```

빌드:

```bash
npm run build:web
npm run build:electron
npm run build:mobile
```

플랫폼 프로젝트 동기화 및 열기:

```bash
npm run build:ios
npm run build:android
```

검사:

```bash
npm run lint
```

## CLI 배포본 실행

CLI 압축 파일을 풀고 `./cv-val`을 실행합니다. 실행 파일과 함께 제공되는 ONNX Runtime 및 `models` 디렉터리를 같은 위치에 유지하세요. CLI 실행에 Node.js는 필요하지 않습니다.

기본 v3 모델 자산은 약 1.1 GiB를 차지합니다. 업데이트할 때는 압축 파일 전체를 새 디렉터리에 풉니다. 사용자 모델 저장소는 별도로 유지됩니다.

로컬 배포본은 `npm run build:cli` 후 `npm run package:cli`로 `out/cli-package`에 생성합니다. 빌드에는 Rust toolchain과 FFmpeg 정적 빌드 도구가 필요합니다. ZIP 추출은 Rust 구현을 사용합니다. GitHub Actions의 `deploy.yml`은 Windows와 macOS에서 각각 빌드하고 배포본을 생성합니다.

## CLI 사용

CLI는 GUI 없이 분석 데이터 파일을 검사, 검증, 변환하고 영상을 분석하는 Rust 실행 파일입니다. 영상은 정적으로 포함한 FFmpeg 라이브러리로 디코딩하며 시스템 `ffmpeg` 실행 파일을 사용하지 않습니다.

Electron도 동일한 Rust 실행 파일의 `service` 모드를 사용합니다. 실행 파일이나 ONNX Runtime을 사용할 수 없으면 기존 JavaScript 경로로 전환합니다. `CV_VAL_NATIVE_SERVICE`는 기존 독립 서비스 실행 파일의 경로를 지정하는 호환 설정입니다.

```bash
npm run cli -- --help
npm run cli -- inspect --input sample.cvbl --json
npm run cli -- validate --input sample.cvbl --json
npm run cli -- export --input sample.cvbl --format csv --json
npm run cli -- models --json
npm run cli -- models --add-model ./model-package --json
npm run cli -- decode --input sample.mp4 --frames-dir ./sample.frames --json
npm run cli -- analyze --input ./sample.frames --type ball --json
npm run cli -- analyze --input sample.mp4 --type ball --model yolo11n-ball --json
```

`decode`는 RGB 프레임, 타임스탬프, 매니페스트를 디렉터리에 저장합니다. `--frames-dir`을 생략하면 작업 디렉터리에 `sample.mp4.frames`를 만듭니다. 영상 입력으로 `analyze`를 실행하면 같은 방식으로 저장하거나 원본과 디코더가 일치하는 저장본을 재사용합니다. 프레임이 8 GiB를 넘는 영상은 저장하지 않고 디코딩하면서 분석합니다. 이때 `--frames-dir`을 지정하면 저장할 수 없으므로 오류를 냅니다. `--frames`는 분석할 프레임 수만 제한합니다. 디렉터리 입력은 저장된 프레임을 바로 분석하며 기본 결과 경로는 `sample.frames.pipeline.json`입니다.

CLI 빌드와 검증:

```bash
npm run build:cli
npm run test:cli:options
npm run test:cli
npm run test:cli:models
npm run test:cli:analyze
```

### CLI JSON 예시

성공 응답은 stdout에 단일 JSON object로 출력됩니다.

```json
{
  "ok": true,
  "command": "validate",
  "input": "sample.cvbl",
  "summary": {
    "valid": true,
    "type": "ball",
    "kind": "ball",
    "frameCount": 2
  },
  "warnings": [],
  "durationMs": 4
}
```

실패 응답은 `ok: false`와 `error.code`를 포함합니다.

```json
{
  "ok": false,
  "command": "analyze",
  "error": {
    "code": "MISSING_ANALYSIS_TYPE",
    "message": "--type is required for analyze"
  },
  "warnings": [],
  "durationMs": 1
}
```

### CLI Detector와 모델

`analyze --type ball`은 코어 디코더로 실제 프레임을 읽고 기본 `yolo11n-ball` v3 모델을 실행합니다. `--model`로 다른 기본 모델이나 설치한 v3 패키지를 선택합니다. `--frames`는 처리할 최대 프레임 수입니다. `--mock`은 오류를 반환합니다.

`models --add-model <폴더 또는 ZIP>`은 GUI와 같은 매니페스트 및 파일 해시 검증을 거쳐 모델을 설치합니다. 설치 위치는 기본적으로 `~/.cv-val/models`이며 `CV_VAL_MODEL_STORE`로 변경할 수 있습니다. `models --json`의 `installed`에서 설치 모델 ID와 어댑터를 확인합니다. 같은 ID의 설치 모델이 기본 모델보다 우선합니다.

`models` 명령은 모델 root 상태와 발견된 모델 자산을 출력합니다. 모델 root 우선순위는 `--model-root`, `CV_VAL_MODEL_ROOT`, config `defaults.modelRoot`, 현재 작업 디렉터리의 `public/external/models`, CLI 빌드에 포함된 `out/cli/models` 순서입니다. `npm run build:cli`는 기본 모델과 런타임 자산을 이 디렉터리에 복사하므로 배포 시 `out/cli` 전체를 함께 옮겨야 합니다.

기본 자산은 `v3/<모델 ID>/manifest.json` 아래에 있습니다. 공·배트는 YOLO11 n/s/m/l/x, 자세는 MediaPipe Lite·Full·Heavy를 제공합니다.

### v3 분석 패키지 사용

v3 ZIP은 모델과 실행 단계, 분석 대상별 결과 스키마를 담습니다. 기본 공·배트 모델은 ONNX와 Wasm 매퍼를, 자세 모델은 패키지 내부의 MediaPipe Wasm 실행기를 사용합니다. CLI에 패키지를 설치하고 매니페스트의 `id`를 `--model`에 지정하세요.

```bash
npm run cli -- models --add-model ./my-pipeline.zip --json
npm run cli -- analyze --input ./sample.mp4 --model my-pipeline --output ./sample.pipeline.json --json
```

v3에서는 `--type`을 생략하면 패키지가 선언한 모든 대상이 결과에 포함됩니다. `--type pose|ball|bat`을 지정하면 해당 기본 대상이 선언되어 있는지 확인합니다. 출력 경로를 생략하면 입력 영상 옆에 `<영상 이름>.pipeline.json`을 생성합니다.

Electron과 웹에서는 **새 분석 → pipeline**에서 기본 모델 13종을 바로 선택할 수 있습니다. 모바일은 오프라인용 Pose Lite를 포함하며, 추가 v3 ZIP은 **모델 관리**에서 가져옵니다. 모바일 빌드에서 `VITE_WEB_MODEL_BASE_URL`을 지정하면 나머지 기본 모델도 카탈로그에서 내려받을 수 있습니다. v1·v2 패키지 지원은 종료됐습니다. 자세·공·배트는 기존 오버레이에 연결됩니다. 사용자 정의 대상은 타임라인에서 시각·상태·검출값을 확인할 수 있습니다. 파일 메뉴의 **파이프라인 결과 저장**에서 생성한 `.pipeline.json`은 영상과 모델 없이 앱의 **불러오기**로 열 수 있습니다. 기존 `.cvval`에는 연결된 기본 대상 데이터를 저장할 수 있습니다.

[패키지 규격](docs/model-packages/README.md) · [프레임 처리](docs/analysis/frame-processing.md) · [플랫폼 검증 결과](docs/video-analysis-validation.md)

### Electron에서 분석 및 모델 설치

Electron GUI는 모델 설치·교체·제거, 영상 디코딩과 분석을 Rust 서비스에 위임합니다. Electron은 영상 표시와 편집을 담당하며, GUI에서 분석 진행률을 확인하고 취소할 수 있습니다. 영상은 코어가 첫 RGB 프레임을 준비하면 열립니다. 이후 프레임은 임시 디스크 캐시(영상당 최대 8 GiB)에 순차 저장합니다. GUI와 분석은 준비된 프레임을 바로 사용할 수 있습니다. 디코딩 중에 분석을 시작할 수 있으며, 다음 프레임이 아직 준비되지 않았다면 기다립니다. 캐시 한도를 넘는 긴 영상은 저장하지 않으며, 필요한 프레임만 디코딩해 재생하고 분석은 원본을 디코딩하면서 진행합니다. Electron은 분석 서비스 프로세스와 준비된 모델 세션을 재사용합니다.

Electron 기존 모델 저장소를 CLI로 관리하려면 Electron을 종료하고 `CV_VAL_MODEL_STORE`에 Electron 앱 데이터의 `models` 디렉터리를 지정하세요. `models --add-model`로 같은 ID를 설치하면 패키지 검증 후 교체되고, 다음 앱 실행에서 적용됩니다.

```bash
CV_VAL_MODEL_STORE="/path/to/electron-app-data/models" npm run cli -- models --add-model ./model-package.zip --json
```

### CLI 제한 사항

* 독립 CLI는 FFmpeg 라이브러리의 소프트웨어 디코딩을 사용합니다. 현재 영상 전체를 임시 RGB 프레임 캐시로 변환한 뒤 분석합니다.

* 공·배트 모델은 네이티브 ONNX Runtime에서 실행됩니다. 자세 모델은 패키지가 제공하는 Wasm 실행기를 사용합니다.
* `--type pose|ball|bat`의 기본 모델은 각각 `mediapipe-pose-lite`, `yolo11n-ball`, `yolo11n-bat`입니다. 모든 분석은 `.pipeline.json`을 출력합니다.
* `batch` 명령은 아직 구현되지 않았습니다.
* `inspect`, `validate`, `export`는 `.pipeline.json` 분석 결과와 `.cvval`, `.cvp`, `.cvbl`, `.cvbt` 데이터 파일을 읽습니다. `.json` 입력은 분석 결과로 처리합니다.
* YAML config, stdin 입력, frame range 옵션, overwrite 정책은 후속 작업 범위입니다.
* `--json` 모드에서 stdout은 최종 JSON object 하나만 출력하고, 일반 로그는 stderr를 사용합니다.

### CLI 릴리스 정책

CLI JSON schema, command 이름, exit code, 기본 출력 확장자, config 우선순위, 모델 id는 자동화 스크립트와 AI 에이전트가 의존할 수 있는 계약입니다. 다음 변경은 릴리스 노트에 breaking change로 기록해야 합니다.

* JSON 응답의 top-level 필드 제거 또는 의미 변경
* `error.code` 이름 변경
* 기존 command 또는 option 삭제
* 기본 output path 또는 확장자 변경
* 모델 id, model root 우선순위, 지원 파일 포맷 변경
* exit code 의미 변경

## 데이터와 모델

기본 분석 대상의 v3 결과 변환은 `frontend/shared/apps/workspace/results`에서 관리합니다. 저장된 v3 관측을 열면 호환되는 분석 플러그인 중 결과가 없는 항목을 계산합니다. v3 패키지의 사용자 정의 대상은 자체 스키마와 매퍼를 사용합니다. 모델 파일은 저장소의 `public/external/models`에 포함되어 있으며, 빌드 결과에서 상대 경로 `./external/models/...`로 로드됩니다.

현재 등록된 기능:

* `pose`: MediaPipe Heavy/Full/Lite 모델, 각도/각속도/속도/높이/GRF 분석
* `ball`: YOLO11 계열 ball detector, 공 분석 도구
* `bat`: YOLO11 segmentation 계열 bat detector, 배트 분석 도구, 배트 영상/편집 플러그인

## 기능 가이드

* [워크스페이스 명령 가이드](frontend/docs/frontend-commands.md)

* [자세 분석 가이드](./public/guide/pose.md)
* [공 추적 가이드](./public/guide/track-ball.md)
* [배트 추적 가이드](./public/guide/track-bat.md)

## 개발 참고

* [프론트엔드와 백엔드 의존성 그래프](docs/dependency-graphs.md)에서 내부 모듈, 주요 패키지, 플랫폼별 실행 경계를 확인할 수 있습니다.
* 기존 분석 파일의 브라우저 호환 코드는 `frontend/shared/packages/cv-val-ui/compat`에, Desktop의 파일 캐시와 재조립은 `backend/javascript/packages/cv-val/compat`에 둡니다. 공용 검출기는 `backend/javascript/packages/cv-val/detectors`에 둡니다.
* 내장 영상 오버레이와 편집 확장은 `assets/modules`에서 해당 패널과 함께 관리합니다. 패널은 `ModuleRegistry.ts`에, 영상 오버레이는 `OverlayRegistry.ts`에 등록합니다.
* 분석 계약과 실행용 JS 패키지는 `backend/javascript/packages`, 분석 UI와 패널 모듈은 `frontend/shared/packages`에 둡니다.
* 플랫폼 차이는 `frontend/shared/apps/common/bridges`와 `frontend/shared/shared/bridges`를 통해 처리합니다.
* `frontend/shared/src/_legacy`는 참고용 영역으로 보고, 명시적인 마이그레이션 작업이 없으면 신규 기능의 기준으로 삼지 않습니다.

## 라이선스

© 2026 Underland Lab. All rights reserved.
