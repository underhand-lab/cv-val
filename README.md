# CV-Val

CV-Val은 야구 영상에서 자세, 공, 배트 움직임을 추출하고 검증하기 위한 컴퓨터 비전 분석 도구입니다. 하나의 React/TypeScript 코드베이스로 웹, Electron 데스크톱, Capacitor 모바일 빌드를 지원하며, 분석 결과를 패널형 대시보드에서 영상, 그래프, 테이블, 편집 도구로 확인하는 것을 목표로 합니다.

## 주요 기능

* 자세 분석: MediaPipe Pose 모델을 사용해 관절 각도, 각속도, 속도, 높이, GRF 관련 지표를 계산합니다.
* 공 추적: YOLO 기반 모델로 야구공 위치를 추적하고 궤적 데이터를 분석합니다.
* 배트 추적: YOLO segmentation 모델로 배트 후보와 궤적을 다룹니다.
* 패널 대시보드: Video, Pose 3D, Graph, Table, EditTrackBall, EditTrackBat 모듈을 추가하고 재배치할 수 있습니다.
* 데이터 파일 처리: `.cvp`, `.cvbl`, `.cvbt`, `.cvval` 분석 데이터와 주요 비디오 파일을 불러오고 저장합니다.
* 런타임 모델 로딩: `public/external/models` 아래의 MediaPipe, YOLO 모델 파일을 브라우저/Electron 런타임에서 사용합니다.
* 플랫폼 브리지: 웹, Electron, 모바일 환경별 파일 처리와 내비게이션 차이를 브리지 계층으로 흡수합니다.

## 기술 스택

* Frontend: React 19, TypeScript, Vite
* Desktop: Electron, electron-vite, electron-builder
* 모바일: Capacitor iOS. Android는 후순위 지원 대상으로 빌드는 제공하지만 전체 기능과 실기 동작은 아직 검증하지 않았습니다.
* CV/ML: MediaPipe Tasks Vision, TensorFlow.js, YOLO web model assets
* Visualization: Chart.js, Three.js
* UI/Layout: React Resizable Panels, React Grid Layout, custom UI bridge components
* Media: Mediabunny
* Localization: i18next, react-i18next

## 프로젝트 구조

```text
src/
  main.tsx              # React bootstrap
  App.tsx               # HashRouter, external file bridge, main AppPage 연결
  _legacy/              # 이전 페이지 구현 보관 영역

@apps/
  FeatureRegistry.ts    # 기능별 detector/tool/module 등록
  pages/                # 현재 앱 shell
  features/             # pose, track-ball, track-bat, app 설정 UI
  common/               # 플랫폼별 브리지와 외부 파일 핸들러

@packages/
  cv-val/               # 분석 데이터, detector/processor, 모듈, hooks
  panel-layout/         # 재사용 가능한 패널 레이아웃 시스템

@shared/
  bridges/              # UI bridge abstraction
  components/           # 공용 컴포넌트
  service/              # 영상/이미지 변환 서비스
  utils/                # 저장, 내보내기, i18n, 수학 유틸

public/
  external/models/      # 런타임 CV 모델 파일
  guide/                # 기능별 Markdown 가이드
```

상세한 책임 분리는 [아키텍처](ARCHITECTURE.md), 테마와 공용 UI는 [디자인 시스템](docs/design-system/README.md), 진행 기록은 [브랜치별 작업 기록](working/README.md)을 참고하세요.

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

## CLI 사용

CLI는 GUI 없이 분석 데이터 파일을 검사, 검증, 변환하고 영상을 분석하기 위한 Node.js 실행 표면입니다. 영상 분석에는 시스템의 `ffmpeg`와 `ffprobe`가 필요합니다. CLI 추론은 브라우저 없이 실행됩니다.

```bash
npm run cli -- --help
npm run cli -- inspect --input sample.cvbl --json
npm run cli -- validate --input sample.cvbl --json
npm run cli -- export --input sample.cvbl --format csv --json
npm run cli -- models --json
npm run cli -- models --add-model ./model-package --json
npm run cli -- analyze --input sample.mp4 --type ball --model yolo11n-ball --json
```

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

`analyze --type ball`은 MediaBunny로 실제 프레임을 디코딩하고 앱과 같은 YOLO 공 검출 엔진을 실행합니다. 기본 모델은 `yolo11n-ball`이며 `--model`로 다른 기본 YOLO11 공 모델이나 설치된 `tfjs-yolo-ball` 패키지를 선택합니다. `--frames`는 처리할 최대 프레임 수입니다. `--mock`은 오류를 반환합니다.

`models --add-model <폴더 또는 ZIP>`은 GUI와 같은 매니페스트 및 파일 해시 검증을 거쳐 모델을 설치합니다. 설치 위치는 기본적으로 `~/.cv-val/models`이며 `CV_VAL_MODEL_STORE`로 변경할 수 있습니다. `models --json`의 `installed`에서 설치 모델 ID와 어댑터를 확인합니다. 같은 ID의 설치 모델이 기본 모델보다 우선합니다.

`models` 명령은 모델 root 상태와 발견된 모델 자산을 출력합니다. 모델 root 우선순위는 `--model-root`, `CV_VAL_MODEL_ROOT`, config `defaults.modelRoot`, 현재 작업 디렉터리의 `public/external/models`, CLI 빌드에 포함된 `out/cli/models` 순서입니다. `npm run build:cli`는 기본 모델과 런타임 자산을 이 디렉터리에 복사하므로 배포 시 `out/cli` 전체를 함께 옮겨야 합니다.

대표 모델 자산:

* `pose`: `mediapipe/pose_landmarker_lite.task`, `mediapipe/pose_landmarker_full.task`, `mediapipe/pose_landmarker_heavy.task`
* `ball`: `yolo11/*_web_model`, `yolo26/yolo26n_web_model`
* `bat`: `yolo11/*-seg_web_model`

### Electron에서 분석 및 모델 설치

Electron GUI는 모델 설치·교체·제거와 모든 영상 분석을 번들된 CLI 프로세스에 위임합니다. Electron은 영상 표시와 편집을 담당하며, GUI에서 분석 진행률을 확인하고 취소할 수 있습니다.

Electron 기존 모델 저장소를 CLI로 관리하려면 Electron을 종료하고 `CV_VAL_MODEL_STORE`에 Electron 앱 데이터의 `models` 디렉터리를 지정하세요. `models --add-model`로 같은 ID를 설치하면 패키지 검증 후 교체되고, 다음 앱 실행에서 적용됩니다.

```bash
CV_VAL_MODEL_STORE="/path/to/electron-app-data/models" npm run cli -- models --add-model ./model-package.zip --json
```

### CLI 제한 사항

* 기존 TF.js YOLO11 공·배트는 Node의 TF.js CPU 백엔드에서 실행됩니다. 기존 ONNX YOLO11 공 패키지는 같은 입출력 규격으로 Node의 ONNX Runtime Wasm에서 실행됩니다. v2 패키지는 별도 Node Wasm 워커에서 실행됩니다.
* MediaPipe 자세 모델의 기존 `.task` 패키지를 사용하려면 MediaPipe가 설치된 Python 환경이 필요합니다. 기본값은 `python3`이고 다른 실행 파일은 `CV_VAL_PYTHON`으로 지정합니다. Electron도 실행 시 이 환경 변수를 상속합니다.
* `ffmpeg`·`ffprobe`는 PATH와 macOS 표준 Homebrew 경로에서 찾습니다. 별도 위치는 `CV_VAL_FFMPEG`·`CV_VAL_FFPROBE`로 지정할 수 있습니다. CPU 실행은 브라우저 GPU 실행과 속도 및 작은 수치 차이가 있을 수 있습니다.
* 기본 자세 모델은 `mediapipe-pose-lite`, 기본 배트 모델은 `yolo11n-bat`입니다. 설치한 모델은 `--type pose|ball|bat`와 `--model <ID>`로 선택할 수 있습니다.
* `batch` 명령은 아직 구현되지 않았습니다.
* `inspect`, `validate`, `export`는 `.cvval`, `.cvp`, `.cvbl`, `.cvbt` 데이터 파일 중심으로 동작합니다.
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

분석 기능은 `@apps/FeatureRegistry.ts`에 등록된 detector와 analysis tool 구성을 기준으로 동작합니다. 모델 파일은 저장소의 `public/external/models`에 포함되어 있으며, 빌드 결과에서 상대 경로 `./external/models/...`로 로드됩니다.

현재 등록된 기능:

* `pose`: MediaPipe Heavy/Full/Lite 모델, 각도/각속도/속도/높이/GRF 분석
* `ball`: YOLO11 계열 ball detector, 공 분석 도구
* `bat`: YOLO11 segmentation 계열 bat detector, 배트 분석 도구, 배트 영상/편집 플러그인

## 기능 가이드

* [자세 분석 가이드](./public/guide/pose.md)
* [공 추적 가이드](./public/guide/track-ball.md)
* [배트 추적 가이드](./public/guide/track-bat.md)

## 개발 참고

* 새 분석 도메인은 `@apps/features/<domain>`에 기능별 데이터, detector, plugin, tool을 추가한 뒤 `@apps/FeatureRegistry.ts`에 등록합니다.
* 공통 분석 흐름이나 패널 모듈은 `@packages/cv-val` 또는 `@packages/panel-layout`에 둡니다.
* 플랫폼 차이는 `@apps/common/bridges`와 `@shared/bridges`를 통해 처리합니다.
* `src/_legacy`는 참고용 영역으로 보고, 명시적인 마이그레이션 작업이 없으면 신규 기능의 기준으로 삼지 않습니다.

## 라이선스

© 2026 Underland Lab. All rights reserved.
