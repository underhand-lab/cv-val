# CLI Support TODO

## Goal

- AI 에이전트와 자동화 스크립트가 CV-Val 분석 기능을 GUI 없이 사용할 수 있도록 CLI를 추가한다.
- 영상 입력, detector 선택, 분석 실행, 결과 저장, 로그/오류 출력을 모두 비대화형으로 처리할 수 있게 한다.

## 1. CLI 요구사항 정의

- [x] CLI의 1차 사용 시나리오를 확정한다.
  - 단일 영상 분석: 하나의 영상 파일을 입력받아 지정 detector를 실행하고 결과 파일을 생성한다.
  - 여러 영상 배치 분석: 디렉터리 또는 glob 입력을 받아 동일한 detector/model 설정으로 여러 영상을 처리한다.
  - 기존 분석 파일 검증/요약: `.cvval`, `.cvp`, `.cvbl`, `.cvbt` 파일을 읽어 파싱 가능 여부와 데이터 요약을 확인한다.
  - 분석 결과 내보내기: 분석 데이터를 JSON 또는 CSV로 내보내 AI 에이전트와 외부 스크립트가 후속 처리할 수 있게 한다.
- [x] AI 에이전트 사용을 위한 출력 계약을 정의한다.
  - `--json` 사용 시 stdout은 단일 JSON object 또는 JSON Lines만 출력한다.
  - 사람이 읽는 진행 로그, 경고, 디버그 로그는 stderr로 출력한다.
  - 성공 결과에는 `ok`, `command`, `input`, `outputs`, `summary`, `warnings`, `durationMs` 필드를 포함한다.
  - 실패 결과에는 `ok`, `command`, `error.code`, `error.message`, `error.details`, `warnings`, `durationMs` 필드를 포함한다.
  - 배치 결과에는 전체 성공 여부와 별개로 파일별 `status`, `input`, `outputs`, `error`, `durationMs`를 포함한다.
  - 명령은 프롬프트 입력 없이 종료되어야 하며, 실패 원인은 종료 코드와 JSON error object로 모두 판별 가능해야 한다.
- [x] CLI 명령 이름과 하위 명령을 설계한다.
  - `cv-val analyze`: 단일 영상 분석 실행
  - `cv-val batch`: 여러 영상 배치 분석 실행
  - `cv-val inspect`: 분석 데이터 파일 요약 출력
  - `cv-val validate`: 분석 데이터 파일 무결성 검증
  - `cv-val export`: 분석 결과를 JSON/CSV 등 외부 처리 형식으로 변환
  - `cv-val models`: 사용 가능한 detector/model 목록과 모델 경로 상태 출력
- [x] 최소 지원 옵션을 정의한다.
  - 공통 옵션: `--json`, `--quiet`, `--verbose`, `--config`, `--cwd`, `--version`, `--help`
  - 입력/출력 옵션: `--input`, `--output`, `--format`, `--overwrite`
  - 분석 옵션: `--detector`, `--model`, `--model-root`, `--start-frame`, `--end-frame`, `--frame-step`
  - 배치 옵션: `--input-dir`, `--glob`, `--output-dir`, `--on-existing`
  - 로그 옵션 우선순위: `--quiet`이 가장 강하고, 그 다음 `--json`, `--verbose` 순서로 적용한다.
  - 설정 우선순위: CLI 인자 > `--config` 파일 > 프로젝트 기본값 순서로 적용한다.

## 2. 분석 코어 분리

- [x] 현재 UI/Electron 의존 없이 실행 가능한 분석 코어 경계를 정리한다.
  - Core로 유지할 영역:
    - `IDetector` 계약: `initialize()`, `process(image)`
    - `Processor`의 상태 없는 분석 순서: 영상 로드 완료 후 detector 초기화, frame 반복, `data.addDataAt`, `cvval.set`
    - `CVValData`, `CVValDataStore`, `CVValAnalysisToolManager`의 분석 데이터 저장/도구 실행 책임
    - pose, ball, bat의 `DataClass`와 analysis tool 계산 로직
    - feature id, detector id, model id, output format 같은 CLI 명령 입력 모델
  - Adapter로 분리할 영역:
    - detector 로딩: 모델 경로와 런타임 backend 선택은 `DetectorFactory`/`ModelResolver`에서 처리
    - 영상 프레임 추출: 브라우저 `MediaBunnyVideoToImageList`와 Node.js 프레임 추출기를 `FrameSource` 계약 뒤로 분리
    - processor 실행: `Processor`가 `FileList | Blob[]` 대신 `FrameSource` 또는 `DecodedVideo`를 받을 수 있도록 새 core runner 추가
    - 분석 데이터 생성: `FeatureRegistry`의 UI 모듈/플러그인과 data/tool 등록을 분리해 CLI registry를 구성
    - 파일 저장: `Blob` 생성과 브라우저 다운로드 대신 `AnalysisSerializer`가 `ArrayBuffer`/`Uint8Array`/stream을 반환하고 Node 저장 adapter가 디스크에 기록
- [x] 브라우저 전용 API 사용 지점을 조사한다.
  - `File`:
    - `Processor.loadVideo(videoList: FileList | Blob[])`
    - `CVValData.loadFromFile(file: File, ...)`
    - `CVValFileHandler.loadFromFile(file: File, ...)`
    - pose/ball/bat data의 `loadFromFile`
    - `ExternalFileHandler`, app hook의 외부 파일 입력
  - `Blob`:
    - `CVValData.toBlob`
    - `CVValFileHandler.toBlob`
    - pose/ball/bat data의 `toBlob`
    - MediaBunny video/image 변환 서비스
  - `URL.createObjectURL`:
    - `frontend/shared/shared/utils/save-blob.ts`
    - `frontend/shared/shared/utils/exportVideo.ts`
    - CLI 저장 경로에서는 사용 금지
  - DOM video/canvas:
    - `CVValFileHandler.toBlob`의 `document.createElement('canvas')`
    - pose/ball/bat data의 `ImageBitmap -> Blob` 변환
    - YOLO detector의 `document.createElement('canvas')`, `tf.browser.fromPixels`
    - 영상/오버레이 모듈과 editor plugin의 canvas 렌더링
  - Electron dialog/file bridge:
    - `frontend/desktop/electron/main.ts`의 `dialog.showSaveDialog`
    - `frontend/shared/shared/utils/save-blob.ts`의 Electron IPC 저장
    - `frontend/shared/apps/common/utils/ExternalFileHandler.tsx`의 Electron 외부 파일 이벤트
    - CLI에서는 Electron bridge를 사용하지 않고 Node `fs` 기반 adapter를 사용
- [x] CLI에서 사용할 Node.js용 adapter 계층을 설계한다.
  - `CliInputAdapter`
    - CLI 경로, glob, stdin 후보를 정규화한다.
    - 입력 파일 확장자와 mime 추정값을 `CliInputFile`로 제공한다.
    - 브라우저 `File` 객체를 만들지 않고 `path`, `name`, `size`, `buffer/stream`을 제공한다.
  - `FrameSourceAdapter`
    - `videoPath`와 frame range 옵션을 받아 frame iterator를 제공한다.
    - core runner에는 `frames`, `metadata`, `sourceName`만 전달한다.
    - 브라우저 구현은 기존 `MediaBunnyVideoToImageList`, CLI 구현은 Node 디코더 또는 별도 의존성으로 구현한다.
  - `DetectorFactory`
    - feature id와 detector/model id로 detector instance를 생성한다.
    - 브라우저 detector와 CLI detector를 분기할 수 있게 한다.
    - 모델 경로는 `ModelResolver`에서 받은 절대/상대 URL만 사용한다.
  - `ModelResolver`
    - `--model-root`, config, 프로젝트 기본 `public/external/models` 순서로 모델 루트를 결정한다.
    - `cv-val models` 명령에서 같은 resolver를 사용해 누락 모델을 보고한다.
  - `AnalysisStorageAdapter`
    - `.cvval`, `.cvp`, `.cvbl`, `.cvbt`, JSON, CSV 출력을 디스크에 저장한다.
    - core serializer 결과를 Node `fs.writeFile` 또는 stream으로 기록한다.
    - overwrite/skip/fail 정책을 적용한다.
  - `ProgressReporter`
    - core 진행 상태를 CLI JSON/JSONL/stderr 출력 계약에 맞게 변환한다.
- [x] 기존 UI 분석 흐름과 CLI 분석 흐름이 같은 데이터 타입을 공유하도록 정리한다.
  - 공유할 타입:
    - `AnalysisType`
    - `IAnalysisData`
    - `IAnalysisTool`
    - `IDetector`
    - `CVValData`
    - pose/ball/bat detection result 타입
    - video metadata 타입
  - UI 전용으로 유지할 타입:
    - `AnalysisModule`
    - video/editor plugin
    - React hook state
    - Electron navigation/file bridge state
  - registry 분리 방향:
    - 현재 `FEATURE_REGISTRY`는 DataClass, detector instance, tools, UI module/plugin을 함께 묶는다.
    - CLI는 detector instance를 미리 생성하지 않는 `CLI_FEATURE_REGISTRY` 또는 `FeatureCoreRegistry`를 사용한다.
    - data/tool 등록은 공유하되 UI module과 editor/plugin은 CLI registry에서 제외한다.
- [x] 공개 API 변경이 필요한 경우 별도 승인 대상으로 기록한다.
  - 승인 필요 가능성이 있는 변경:
    - `Processor.loadVideo(FileList | Blob[])` 시그니처를 직접 변경하는 작업
    - `CVValData`의 raw image 저장 타입을 `ImageBitmap[]`에서 다른 frame 타입으로 바꾸는 작업
    - `IAnalysisData.addDataAt(idx, rawImg, data)`의 `rawImg` 타입을 바꾸는 작업
    - `.cvval`, `.cvp`, `.cvbl`, `.cvbt` 저장 포맷 변경
    - 기존 `FEATURE_REGISTRY` 구조를 UI와 CLI 공용으로 깨는 변경
  - 승인 없이 가능한 우선 작업:
    - 기존 API를 유지한 채 `CoreAnalysisRunner`를 새로 추가한다.
    - browser adapter와 node adapter를 새 인터페이스로 추가한다.
    - CLI 전용 registry/factory/resolver를 추가한다.
    - 기존 저장 포맷을 유지하는 inspect/validate/export serializer를 추가한다.

## 3. CLI 엔트리포인트 구성

- [x] CLI 소스 위치를 결정한다.
  - 위치: `backend/javascript/packages/cv-val/cli`
  - 이유:
    - CLI는 React/Electron 앱 shell이 아니라 `backend/javascript/packages/cv-val`의 데이터, detector, processor, serializer를 사용하는 실행 표면이다.
    - `frontend/shared/apps/cli`로 두면 앱 계층과 core 계층의 의존 방향이 흐려진다.
    - `scripts/cli`는 개발 보조 스크립트 느낌이 강해 배포 가능한 CLI 엔트리포인트로 부적합하다.
  - 권장 구조:
    - `backend/javascript/packages/cv-val/cli/index.ts`: shebang과 main bootstrap
    - `backend/javascript/packages/cv-val/cli/commands`: command handler
    - `backend/javascript/packages/cv-val/cli/adapters`: Node input/storage/progress adapter
    - `backend/javascript/packages/cv-val/cli/schema`: CLI JSON output schema와 option 타입
    - `backend/javascript/packages/cv-val/cli/registry`: CLI 전용 feature/model registry
- [x] `package.json`에 `bin` 엔트리 추가 여부를 결정한다.
  - 추가한다.
  - 권장 `bin`:
    - `"cv-val": "./out/cli/index.js"`
  - `private: true` 상태에서도 로컬 `npm link`, `npx` 유사 실행, CI smoke test에 유용하므로 `bin` 계약은 먼저 둔다.
  - 실제 `package.json` 수정은 CLI 엔트리포인트 구현 단계에서 수행한다.
- [x] 개발 실행 스크립트를 추가한다.
  - 추가할 스크립트:
    - `"cli": "tsx backend/javascript/packages/cv-val/cli/index.ts"`
    - `"build:cli": "tsc -p tsconfig.cli.json"`
    - `"test:cli": "node scripts/verify-cli-contract.mjs"`
  - 예시 실행:
    - `npm run cli -- inspect --input sample.cvval --json`
    - `npm run cli -- validate --input sample.cvbl --json`
    - `npm run cli -- analyze --input sample.mp4 --detector pose --model mp-lite --output sample.cvval --json`
    - `npm run cli -- batch --input-dir ./videos --glob "*.mp4" --detector ball --model yolo11n-ball --output-dir ./results --json`
  - `tsx` 의존성 추가는 새 의존성 변경이므로 구현 시 사용자 승인 또는 별도 TODO 처리 대상이다.
- [x] CLI 빌드 방식을 정한다.
  - 1차 개발 실행: `tsx` 기반 TypeScript 직접 실행
  - 1차 배포 빌드: `tsc -p tsconfig.cli.json`로 Node ESM 출력
  - Vite library build는 사용하지 않는다.
  - 이유:
    - CLI는 브라우저 번들 최적화보다 Node ESM, shebang, sourcemap, fs/path 호환성이 중요하다.
    - Vite 설정은 현재 web/mobile/electron 모드 중심이라 CLI와 결합하면 산출물 경계가 흐려진다.
- [x] Electron/Vite 앱 빌드와 CLI 빌드 산출물이 충돌하지 않도록 출력 경로를 분리한다.
  - CLI 출력 경로: `out/cli`
  - Electron main/preload 출력 경로: 기존 `out/main`, `out/preload` 유지
  - Web/mobile 출력 경로: 기존 `dist` 유지
  - Electron 배포 artifact 출력 경로: 기존 `dist` 설정 유지
  - CLI용 `tsconfig.cli.json`에는 React 앱 entry와 UI 모듈을 포함하지 않는다.
  - `electron-builder`의 `"files": ["out/**"]`는 CLI 포함 여부를 릴리스 정책에서 별도 결정한다.

## 4. 명령별 작업

### `analyze`

- [x] 단일 영상 입력을 받아 지정 detector를 실행한다.
  - 필수 입력: `--input <video-path>`, `--detector <pose|ball|bat>`
  - 선택 입력: `--model`, `--output`, `--format`, `--model-root`, `--start-frame`, `--end-frame`, `--frame-step`, `--json`
  - 실행 순서:
    - 입력 영상 존재/확장자 검증
    - 모델 경로 resolve
    - frame source 생성
    - detector 초기화
    - frame별 inference 실행
    - analysis tool 실행
    - 결과 저장
    - JSON summary 출력
- [x] pose, ball, bat detector 선택을 지원한다.
  - detector id:
    - `pose`
    - `ball`
    - `bat`
  - unknown detector는 exit code `2`와 `INVALID_DETECTOR` 오류로 실패한다.
  - detector별 지원 모델 목록은 `cv-val models --detector <id> --json`으로 확인 가능해야 한다.
- [x] detector별 모델 선택 옵션을 지원한다.
  - pose:
    - `mp-heavy`
    - `mp-full`
    - `mp-lite`
  - ball:
    - `yolo11x-ball`
    - `yolo11l-ball`
    - `yolo11m-ball`
    - `yolo11s-ball`
    - `yolo11n-ball`
  - bat:
    - `yolo11x-bat`
    - `yolo11l-bat`
    - `yolo11m-bat`
    - `yolo11s-bat`
    - `yolo11n-bat`
  - 기본 모델:
    - pose: `mp-lite`
    - ball: `yolo11n-ball`
    - bat: `yolo11n-bat`
  - 누락/잘못된 모델은 exit code `3`과 `MODEL_NOT_FOUND` 또는 `INVALID_MODEL` 오류로 실패한다.
- [x] 결과를 `.cvval` 또는 detector별 데이터 파일로 저장한다.
  - 기본 출력:
    - `--format cvval`: 통합 `.cvval`
  - detector별 출력:
    - pose: `.cvp`
    - ball: `.cvbl`
    - bat: `.cvbt`
  - `--output`이 없으면 입력 파일명 기준으로 결과 경로를 생성한다.
  - 기존 파일 처리 정책은 `--overwrite` 또는 `--on-existing`에 따른다.
- [x] 분석 메타데이터를 함께 저장한다.
  - 필수 metadata:
    - 입력 파일 경로
    - 입력 파일 크기
    - detector
    - model
    - model root
    - output format
    - 실행 시작/종료 시각
    - 실행 시간
    - frame count
    - processed frame count
    - frame range
    - warning 목록
    - error 목록
  - JSON summary의 `outputs`에는 생성된 모든 파일 경로와 format을 포함한다.

### `batch`

- [x] 디렉터리 또는 glob 입력을 지원한다.
  - 입력 방식:
    - `--input-dir <dir> --glob "*.mp4"`
    - `--input <file>` 반복 입력은 2차 지원 후보
  - 기본 glob:
    - `*.mp4`
    - `*.mov`
    - `*.avi`
    - `*.mkv`
  - 출력은 `--output-dir`에 입력 상대 경로 구조를 유지해 저장한다.
- [x] 각 입력 파일의 성공/실패를 독립적으로 기록한다.
  - 한 파일 실패가 전체 배치를 즉시 중단하지 않는다.
  - 각 item은 `input`, `status`, `outputs`, `warnings`, `error`, `durationMs`를 가진다.
  - `status` 값:
    - `success`
    - `skipped`
    - `failed`
  - 모든 파일 실패 시 exit code `4`, 일부 실패 시 exit code `1`, 모두 성공/skip이면 exit code `0`을 사용한다.
- [x] 배치 결과 summary JSON을 생성한다.
  - summary 필드:
    - `total`
    - `succeeded`
    - `failed`
    - `skipped`
    - `durationMs`
    - `outputDir`
    - `items`
  - `--json`에서는 stdout에 최종 summary object만 출력한다.
  - 진행 로그는 stderr 또는 JSONL progress mode로만 출력한다.
- [x] 재실행 시 기존 결과 파일 처리 정책을 정의한다.
  - `overwrite`: 기존 결과 파일을 덮어쓴다.
  - `skip`: 기존 결과 파일이 있으면 해당 입력을 건너뛰고 `status: "skipped"`로 기록한다.
  - `fail`: 기존 결과 파일이 있으면 해당 입력을 실패 처리한다.
  - 기본값: `fail`

### `inspect`

- [x] `.cvval`, `.cvp`, `.cvbl`, `.cvbt` 파일의 요약 정보를 출력한다.
  - 필수 입력: `--input <analysis-path>`
  - 출력 정보:
    - 파일 경로
    - 파일 크기
    - format
    - version
    - video metadata 존재 여부
    - 포함된 analysis type 목록
    - 파싱 가능 여부
- [x] 저장된 feature, frame range, 데이터 포인트 수를 출력한다.
  - feature별 summary:
    - `type`
    - `frameCount`
    - `dataPointCount`
    - `firstFrame`
    - `lastFrame`
    - `hasRawImages`
    - `analysisTools`
  - 데이터가 비어 있어도 성공적으로 파싱되면 exit code `0`과 warning을 반환한다.
- [x] AI가 후속 작업을 결정할 수 있도록 JSON schema를 안정화한다.
  - stdout JSON shape:
    - `ok`
    - `command`
    - `input`
    - `format`
    - `version`
    - `summary`
    - `warnings`
    - `durationMs`
  - inspect는 파일을 수정하지 않는다.
  - schema 변경은 CLI breaking change로 취급한다.

### `validate`

- [x] 분석 데이터 파일의 파싱 가능 여부를 검증한다.
  - 필수 입력: `--input <analysis-path>`
  - `.cvval`, `.cvp`, `.cvbl`, `.cvbt` 모두 지원한다.
  - 파일을 끝까지 읽고 header, payload size, analysis blob 경계를 검증한다.
- [x] 필수 필드 누락, frame index 오류, 빈 데이터 등을 검사한다.
  - 검증 항목:
    - header JSON 파싱 가능 여부
    - version 존재 여부
    - video metadata 구조
    - analysis type 지원 여부
    - frame index 음수/중복/역순 여부
    - frame count와 데이터 배열 길이 불일치 여부
    - 빈 analysis data 여부
  - warning과 error를 구분한다.
  - warning만 있으면 exit code `0`, error가 있으면 exit code `1`을 사용한다.
- [x] 실패 시 오류 위치와 원인을 JSON으로 출력한다.
  - error item 필드:
    - `code`
    - `message`
    - `path`
    - `offset`
    - `details`
  - 파싱 자체가 불가능한 파일은 `INVALID_ANALYSIS_FILE` 오류로 반환한다.

### `export`

- [x] 분석 결과를 JSON으로 내보낸다.
  - 필수 입력: `--input <analysis-path>`, `--output <output-path>`
  - 지원 format:
    - `json`
    - `csv`
  - JSON export는 원본 분석 데이터와 metadata를 포함한다.
  - `--pretty`는 사람이 읽기 쉬운 JSON 출력 옵션으로 2차 지원한다.
- [x] 테이블 분석 결과를 CSV로 내보낸다.
  - CSV export는 feature별 flat row를 생성한다.
  - 공통 columns:
    - `feature`
    - `frame`
    - `metric`
    - `value`
    - `unit`
    - `source`
  - feature별 좌표/검출 정보는 JSON 문자열 컬럼으로 보존한다.
- [x] 필요 시 frame별 요약 데이터를 별도 파일로 분리한다.
  - `--split-by-frame` 옵션을 사용한다.
  - 출력 디렉터리에는 `frames/<frame-index>.json` 형태로 저장한다.
  - 대용량 export는 메모리 사용량을 줄이기 위해 stream writer를 우선 검토한다.
  - export 결과 summary에는 생성 파일 수와 총 byte 수를 포함한다.

## 5. AI 친화 인터페이스

- [x] 모든 명령은 프롬프트 입력 없이 완료되도록 만든다.
  - CLI는 interactive prompt를 제공하지 않는다.
  - 필수 인자가 없으면 질문하지 않고 exit code `2`와 `MISSING_REQUIRED_OPTION`으로 실패한다.
  - overwrite, skip, fail 같은 선택은 `--overwrite`, `--on-existing`, config 기본값으로만 결정한다.
  - stdin은 명시적으로 `--input -`를 지정한 경우에만 읽는다.
  - 장시간 명령도 progress event만 출력하고 사용자 입력을 기다리지 않는다.
- [x] 모든 오류는 stderr와 JSON error object 양쪽에서 확인 가능하게 한다.
  - `--json` 모드:
    - stdout: 최종 success/error JSON object만 출력한다.
    - stderr: 사람이 읽는 error summary와 debug log를 출력한다.
  - 기본 모드:
    - stderr: 오류 메시지와 원인을 사람이 읽을 수 있게 출력한다.
    - stdout: 성공 시 간단한 summary를 출력할 수 있다.
  - 공통 error object:
    - `ok: false`
    - `command`
    - `error.code`
    - `error.message`
    - `error.details`
    - `warnings`
    - `durationMs`
  - stack trace는 `--verbose` 또는 `log.level=debug`에서만 출력한다.
- [x] 로그 레벨을 구분한다.
  - `silent`:
    - stdout/stderr 일반 로그를 출력하지 않는다.
    - `--json` error object는 stdout에 유지한다.
  - `error`:
    - 실패 메시지만 stderr에 출력한다.
  - `warn`:
    - warning과 error를 stderr에 출력한다.
  - `info`:
    - 주요 단계, 결과 경로, summary를 출력한다.
  - `debug`:
    - resolved config, model path, command options, stack trace를 출력한다.
  - 기본값:
    - 일반 모드: `info`
    - `--json` 모드: `warn`
    - `--quiet`: `silent`
    - `--verbose`: `debug`
- [x] JSON 출력 모드를 켜면 일반 진행 로그가 stdout을 오염시키지 않도록 한다.
  - `--json` stdout에는 최종 JSON object 하나만 출력한다.
  - progress가 필요한 경우 `--progress jsonl`을 별도로 지정하고 stderr에 JSON Lines로 출력한다.
  - JSON stdout schema:
    - `ok`
    - `command`
    - `input`
    - `outputs`
    - `summary`
    - `warnings`
    - `error`
    - `durationMs`
  - `console.log` 직접 사용은 CLI 코드에서 금지하고 `ProgressReporter`/`Logger`를 통해서만 출력한다.
- [x] 종료 코드를 정의한다.
  - `0`: 성공
  - `1`: 일반 실패 또는 batch 부분 실패
  - `2`: 입력/옵션/config validation 오류
  - `3`: 모델 resolve 또는 모델 로딩 실패
  - `4`: 분석 실행 실패
  - `5`: 결과 저장 실패
  - `6`: 분석 파일 inspect/validate/export 파싱 실패
  - `7`: 지원하지 않는 기능 또는 런타임 adapter 없음
  - `130`: 사용자가 프로세스를 중단한 경우
- [x] `--help` 출력에 AI 에이전트가 예시로 쓸 수 있는 명령을 포함한다.
  - 공통 help에는 `--json`, `--config`, `--quiet`, `--verbose`, `--model-root`를 반드시 보여준다.
  - 명령별 help에는 최소 하나 이상의 비대화형 예시를 포함한다.
  - 예시:
    - `cv-val inspect --input sample.cvval --json`
    - `cv-val validate --input sample.cvbl --json`
    - `cv-val analyze --input swing.mp4 --detector pose --model mp-lite --output swing.cvval --json`
    - `cv-val batch --input-dir ./videos --glob "*.mp4" --detector ball --model yolo11n-ball --output-dir ./results --json`
  - help 출력은 stdout을 사용하고 exit code `0`으로 종료한다.

## 6. 설정 파일 지원

- [x] CLI 설정 파일 포맷을 결정한다.
  - 1차 지원 포맷: JSON
  - 기본 파일명 후보:
    - `cv-val.config.json`
    - `.cv-valrc.json`
  - YAML은 1차 지원에서 제외한다.
  - 이유:
    - 현재 의존성에 YAML parser가 없다.
    - JSON은 Node 표준 API로 파싱 가능하고 AI 에이전트가 안정적으로 생성/수정하기 쉽다.
  - YAML 지원은 별도 의존성 승인 후 2차 작업으로 검토한다.
- [x] 설정 파일로 detector/model/output/log 옵션을 지정할 수 있게 한다.
  - top-level schema:
    - `version`
    - `defaults`
    - `models`
    - `commands`
  - `defaults`:
    - `json`
    - `quiet`
    - `verbose`
    - `modelRoot`
    - `outputDir`
    - `onExisting`
    - `log.level`
    - `progress`
  - `models`:
    - feature별 기본 모델 지정
    - 예: `pose: "mp-lite"`, `ball: "yolo11n-ball"`, `bat: "yolo11n-bat"`
  - `commands.analyze`:
    - `detector`
    - `model`
    - `format`
    - `frameRange`
    - `frameStep`
  - `commands.batch`:
    - `glob`
    - `outputDir`
    - `onExisting`
  - `commands.export`:
    - `format`
    - `splitByFrame`
- [x] CLI 인자가 설정 파일보다 우선하도록 우선순위를 정의한다.
  - 우선순위:
    - 1. CLI 인자
    - 2. 환경 변수
    - 3. `--config`로 지정한 설정 파일
    - 4. 현재 작업 디렉터리에서 자동 발견한 설정 파일
    - 5. 프로젝트 기본값
  - 환경 변수:
    - `CV_VAL_MODEL_ROOT`
    - `CV_VAL_LOG_LEVEL`
    - `CV_VAL_OUTPUT_DIR`
  - `--cwd`가 지정되면 config 자동 발견과 상대 경로 resolve 기준을 해당 경로로 바꾼다.
  - config validation 실패는 exit code `2`와 `INVALID_CONFIG` 오류로 처리한다.
- [x] 예시 설정 파일을 문서화한다.
  - 예시:
    ```json
    {
      "version": 1,
      "defaults": {
        "json": true,
        "modelRoot": "./public/external/models",
        "outputDir": "./results",
        "onExisting": "fail",
        "log": {
          "level": "warn"
        },
        "progress": "none"
      },
      "models": {
        "pose": "mp-lite",
        "ball": "yolo11n-ball",
        "bat": "yolo11n-bat"
      },
      "commands": {
        "analyze": {
          "format": "cvval",
          "frameStep": 1
        },
        "batch": {
          "glob": "*.mp4",
          "onExisting": "skip"
        },
        "export": {
          "format": "json",
          "splitByFrame": false
        }
      }
    }
    ```
  - 설정 파일 내 상대 경로는 설정 파일 위치 기준으로 해석한다.
  - 설정 파일 schema 변경은 minor version에서만 추가하고, 기존 필드 제거/의미 변경은 breaking change로 취급한다.

## 7. 모델과 리소스 경로

- [x] `public/external/models`를 CLI에서 안정적으로 찾는 resolver를 만든다.
  - resolver 이름: `ModelResolver`
  - 기본 개발 경로: `<project-root>/public/external/models`
  - resolve 우선순위:
    - 1. `--model-root`
    - 2. `CV_VAL_MODEL_ROOT`
    - 3. config `defaults.modelRoot`
    - 4. 현재 작업 디렉터리의 `public/external/models`
    - 5. CLI package 기준 상대 경로 후보
  - resolver 입력:
    - `detector`
    - `model`
    - `modelRoot`
    - `cwd`
  - resolver 출력:
    - `modelId`
    - `modelPath`
    - `runtimePath`
    - `exists`
    - `missingFiles`
  - 현재 확인된 기본 모델 파일:
    - MediaPipe pose: `mediapipe/pose_landmarker_heavy.task`, `mediapipe/pose_landmarker_full.task`, `mediapipe/pose_landmarker_lite.task`
    - MediaPipe wasm: `mediapipe/wasm/*.wasm`
    - YOLO11 ball: `yolo11/yolo11{x,l,m,s,n}_web_model/model.json`
    - YOLO11 bat: `yolo11/yolo11{x,l,m,s,n}-seg_web_model/model.json`
- [x] 개발 환경과 빌드 산출물 환경의 모델 경로 차이를 정리한다.
  - 개발 환경:
    - 기준: repository root
    - 기본 모델 루트: `public/external/models`
  - web / Electron renderer:
    - 기준: Vite public asset
    - 기존 런타임 경로: `./external/models/...`
  - CLI 개발 실행:
    - 기준: `process.cwd()` 또는 `--cwd`
    - Node file path로 resolve한다.
  - CLI 빌드 실행:
    - 기준: `out/cli/index.js`
    - repository root가 보장되지 않을 수 있으므로 `--model-root` 또는 config 사용을 권장한다.
  - Electron packaged app:
    - 모델 포함 여부와 경로는 릴리스 정책에서 결정한다.
    - CLI는 packaged app 내부 리소스 탐색에 의존하지 않는다.
- [x] 모델 파일 누락 시 복구 가능한 오류 메시지를 제공한다.
  - 오류 코드:
    - `MODEL_ROOT_NOT_FOUND`
    - `MODEL_NOT_FOUND`
    - `MODEL_ASSET_MISSING`
    - `MODEL_RUNTIME_MISSING`
  - 오류 메시지에는 다음 정보를 포함한다.
    - 요청 detector/model
    - 탐색한 model root
    - 기대 파일 목록
    - 실제 누락 파일 목록
    - 해결 예시: `--model-root ./public/external/models`
  - `cv-val models --json`은 모델별 `available`, `path`, `missingFiles`를 반환한다.
- [x] 큰 모델 파일을 CLI 배포에 포함할지, 외부 경로로 받을지 결정한다.
  - 1차 CLI는 모델 파일을 배포 산출물에 강제 포함하지 않는다.
  - 기본 정책:
    - 개발/소스 checkout 환경에서는 `public/external/models`를 사용한다.
    - 배포/CI/agent 환경에서는 `--model-root` 또는 config `defaults.modelRoot`로 명시한다.
  - 이유:
    - 모델 디렉터리는 크기가 크고 Electron/web 배포 정책과 CLI 배포 정책이 다를 수 있다.
    - AI 에이전트 자동화에서는 모델 루트를 명시하는 편이 재현성이 좋다.
  - 모델 bundling은 릴리스 준비 섹션에서 별도 결정한다.
- [x] `--model-root` 옵션 필요성을 검토한다.
  - 필요하다.
  - 적용 명령:
    - `analyze`
    - `batch`
    - `models`
  - path 해석:
    - 절대 경로는 그대로 사용한다.
    - 상대 경로는 `--cwd`가 있으면 `--cwd` 기준, 없으면 현재 process cwd 기준으로 해석한다.
  - `--model-root`는 config/env/default보다 우선한다.

## 8. 테스트와 검증

- [x] CLI 옵션 파싱 단위 테스트를 추가한다.
  - 대상:
    - command 선택
    - 필수 옵션 누락
    - `--json`, `--quiet`, `--verbose` 우선순위
    - `--config`, env var, CLI 인자 병합
    - `--model-root`, `--cwd` 상대 경로 해석
  - 테스트 파일 후보:
    - `scripts/verify-cli-options.mjs`
    - 또는 CLI 구현 후 `backend/javascript/packages/cv-val/cli/__tests__/options.test.ts`
  - dependency 추가 전 1차 검증은 Node `assert` 기반 스크립트로 시작한다.
- [x] 데이터 파일 inspect/validate 테스트를 추가한다.
  - 대상:
    - 정상 `.cvval`, `.cvp`, `.cvbl`, `.cvbt` 요약
    - header 손상 파일
    - payload size 불일치
    - 지원하지 않는 analysis type
    - 빈 데이터 warning
  - 기존 `scripts/verify-data-serialization.mjs`의 fixture 생성 로직을 재사용한다.
  - inspect는 파일을 수정하지 않는다는 invariant를 확인한다.
- [x] 작은 샘플 입력으로 analyze smoke test를 추가한다.
  - 1차 smoke 범위:
    - 매우 짧은 샘플 영상 1개
    - 기본 모델 1개
    - `--json` summary schema 확인
    - 결과 파일 생성 확인
  - 모델/영상 fixture가 크면 기본 CI에서는 제외하고 `test:cli:models` 같은 opt-in 스크립트로 분리한다.
  - Node video decoder 의존성이 확정되기 전에는 `FrameSourceAdapter` mock으로 core runner smoke test를 먼저 작성한다.
- [x] JSON stdout이 schema를 지키는지 테스트한다.
  - 검증 항목:
    - stdout이 단일 JSON object로 parse 가능
    - `--json` stdout에 일반 로그가 섞이지 않음
    - error object shape 준수
    - success object shape 준수
    - batch item shape 준수
  - schema 파일 후보:
    - `backend/javascript/packages/cv-val/cli/schema/output-schema.ts`
  - verifier 후보:
    - `scripts/verify-cli-contract.mjs`
- [x] 실패 케이스별 종료 코드 테스트를 추가한다.
  - 케이스:
    - 필수 옵션 누락: `2`
    - invalid config: `2`
    - model root 없음: `3`
    - model 파일 누락: `3`
    - 분석 실행 실패: `4`
    - 저장 경로 쓰기 실패: `5`
    - 분석 파일 파싱 실패: `6`
    - unsupported adapter: `7`
  - stderr/stdout 분리도 함께 검증한다.
- [x] 기존 `npm run test:data`, `npm run lint`, 빌드 검증과 함께 실행할 스크립트를 정한다.
  - 추가할 스크립트:
    - `"test:cli": "node scripts/verify-cli-contract.mjs"`
    - `"test:cli:options": "node scripts/verify-cli-options.mjs"`
    - `"test:cli:models": "node scripts/verify-cli-models.mjs"`
  - 권장 검증 순서:
    - `npm run test:data`
    - `npm run test:cli:options`
    - `npm run test:cli`
    - `npm run lint`
    - `npm run build:cli`
  - 모델/영상이 필요한 `test:cli:models`는 기본 검증에서 제외하고 릴리스 전 또는 수동 검증으로 실행한다.

## 9. 문서화

- [x] README에 CLI 사용 섹션을 추가한다.
  - 추가 위치:
    - `실행 방법` 또는 `개발 참고` 아래에 `CLI 사용` 섹션 추가
  - 포함 내용:
    - 설치/개발 실행
    - 기본 명령 목록
    - `--json` 사용 규칙
    - `--model-root` 설명
    - config 파일 설명
    - 테스트 명령
  - README 반영은 실제 CLI 구현 PR에서 수행한다.
- [x] AI 에이전트용 사용 예시를 추가한다.
  - 단일 분석:
    - `cv-val analyze --input swing.mp4 --detector pose --model mp-lite --output swing.cvval --json`
  - 배치 분석:
    - `cv-val batch --input-dir ./videos --glob "*.mp4" --detector ball --model yolo11n-ball --output-dir ./results --json`
  - 결과 inspect:
    - `cv-val inspect --input swing.cvval --json`
  - 오류 처리:
    - `cv-val validate --input swing.cvval --json`
    - 실패 시 exit code와 `error.code`를 함께 확인한다.
  - 모델 확인:
    - `cv-val models --detector pose --model-root ./public/external/models --json`
- [x] 출력 JSON 예시를 문서화한다.
  - success 예시:
    ```json
    {
      "ok": true,
      "command": "inspect",
      "input": "swing.cvval",
      "outputs": [],
      "summary": {
        "format": "cvval",
        "features": ["pose"],
        "frameCount": 120
      },
      "warnings": [],
      "durationMs": 42
    }
    ```
  - error 예시:
    ```json
    {
      "ok": false,
      "command": "analyze",
      "error": {
        "code": "MODEL_NOT_FOUND",
        "message": "Model file was not found.",
        "details": {
          "detector": "pose",
          "model": "mp-lite",
          "modelRoot": "./public/external/models"
        }
      },
      "warnings": [],
      "durationMs": 12
    }
    ```
- [x] 지원 파일 포맷과 detector 목록을 문서화한다.
  - 입력 영상:
    - `.mp4`
    - `.mov`
    - `.avi`
    - `.mkv`
  - 분석 데이터:
    - `.cvval`
    - `.cvp`
    - `.cvbl`
    - `.cvbt`
  - detector:
    - `pose`: `mp-heavy`, `mp-full`, `mp-lite`
    - `ball`: `yolo11x-ball`, `yolo11l-ball`, `yolo11m-ball`, `yolo11s-ball`, `yolo11n-ball`
    - `bat`: `yolo11x-bat`, `yolo11l-bat`, `yolo11m-bat`, `yolo11s-bat`, `yolo11n-bat`
- [x] 제한 사항을 명시한다.
  - 플랫폼별 영상 디코딩 차이:
    - 브라우저/Electron renderer의 MediaBunny 기반 처리와 Node CLI decoder 결과가 완전히 같지 않을 수 있다.
  - 모델 파일 크기:
    - 모델 파일은 CLI 배포물에 기본 포함하지 않고 `--model-root`로 지정하는 정책을 우선한다.
  - Web/Electron 전용 기능과 CLI 미지원 기능:
    - 패널 레이아웃, 영상 overlay preview, editor plugin, Electron file dialog는 CLI에서 지원하지 않는다.
  - 런타임 제한:
    - detector backend가 Node 환경에서 동일하게 동작하지 않으면 CLI adapter 또는 별도 backend가 필요하다.

## 10. 릴리스 준비

- [x] CLI 버전 출력(`--version`)을 `package.json` 버전과 맞춘다.
  - `--version`은 `package.json`의 `version` 값을 단일 출처로 사용한다.
  - 출력 형식:
    - 일반 모드: `cv-val 0.0.3-beta`
    - `--json` 모드: `{ "ok": true, "command": "version", "version": "0.0.3-beta" }`
  - CLI 빌드 시 version을 하드코딩하지 않는다.
- [x] npm package 배포 여부를 결정한다.
  - 1차 목표에서는 npm package 배포를 하지 않는다.
  - 현재 `package.json`의 `private: true`를 유지한다.
  - CLI는 로컬 개발, repository checkout, CI, AI 에이전트 자동화를 우선 지원한다.
  - npm 배포는 CLI API가 안정화되고 모델 배포 정책이 정리된 뒤 별도 결정한다.
- [x] Electron 앱 배포와 CLI 배포를 같은 릴리스에서 관리할지 결정한다.
  - 버전 번호는 같은 `package.json` 버전을 공유한다.
  - 릴리스 artifact는 분리해서 관리한다.
    - Electron 앱 artifact
    - CLI build artifact
  - Electron 릴리스에 CLI를 반드시 포함하지 않는다.
  - CLI가 Electron packaged resource에 의존하지 않도록 `--model-root`와 config를 지원한다.
- [x] CI에서 CLI smoke test를 실행하도록 구성한다.
  - 기본 CI 대상:
    - `npm run test:data`
    - `npm run test:cli:options`
    - `npm run test:cli`
    - `npm run lint`
    - `npm run build:cli`
  - 모델/영상이 필요한 smoke test는 기본 CI에서 제외하고 opt-in으로 둔다.
    - `npm run test:cli:models`
  - 기본 CI는 작은 fixture와 mock adapter 중심으로 빠르게 유지한다.
- [x] 릴리스 노트에 CLI breaking change 정책을 추가한다.
  - breaking change로 취급할 항목:
    - command 이름 변경/삭제
    - option 이름 변경/삭제
    - exit code 의미 변경
    - `--json` stdout schema의 필드 삭제 또는 의미 변경
    - config schema의 기존 필드 제거 또는 의미 변경
    - 기본 output format 변경
  - non-breaking change:
    - 새 command 추가
    - 새 option 추가
    - JSON schema에 optional field 추가
    - detector/model 추가
  - 릴리스 노트에는 CLI 변경을 별도 `CLI` 섹션으로 기록한다.

## Open Questions

- [x] CLI의 첫 번째 목표는 로컬 개발용인가, 외부 사용자 배포용인가?
  - 결정: 로컬 개발용과 AI 에이전트 자동화를 1차 목표로 한다.
  - 외부 사용자 배포는 CLI contract, 모델 경로 정책, 테스트가 안정화된 뒤 2차 목표로 둔다.
- [x] AI 사용 지원은 Codex/Claude 같은 로컬 에이전트 자동화를 의미하는가, 아니면 별도 API 서버 연동까지 포함하는가?
  - 결정: 1차 목표는 Codex/Claude 같은 로컬 에이전트와 shell 자동화 지원이다.
  - 별도 API 서버 연동은 이번 CLI 범위에 포함하지 않는다.
  - API 서버가 필요해지면 CLI core와 adapter를 재사용하는 별도 서버 작업으로 분리한다.
- [x] CLI에서 실제 detector 실행까지 지원해야 하는가, 아니면 우선 데이터 파일 inspect/export부터 시작할 것인가?
  - 결정: 최종 CLI 범위에는 detector 실행을 포함한다.
  - 구현 순서는 `inspect`, `validate`, `export`를 먼저 만들고, 그 다음 `analyze`, `batch`를 추가한다.
  - 이유: 데이터 파일 명령은 Node 영상 디코딩/모델 backend 의존도가 낮아 빠르게 안정화할 수 있다.
- [x] 영상 프레임 추출을 Node.js에서 처리할 때 추가 의존성 도입을 허용할 것인가?
  - 결정: 바로 추가하지 않는다.
  - 1차 구현은 `FrameSourceAdapter` interface와 mock/small fixture 검증을 먼저 만든다.
  - 실제 Node video decoder 의존성은 후보와 라이선스/빌드 영향 검토 후 사용자 승인으로 도입한다.
- [x] 모델 파일을 저장소 포함 상태로 유지할 것인가, CLI 실행 시 별도 다운로드/경로 지정 방식으로 바꿀 것인가?
  - 결정: 현재 저장소의 `public/external/models` 구조는 유지한다.
  - CLI는 모델 파일을 내부에 가정하지 않고 `--model-root`, env, config로 경로 지정할 수 있게 한다.
  - 별도 다운로드 기능은 1차 범위에서 제외한다.

## Suggested Milestones

- [x] M1: `inspect`, `validate`, `export`로 데이터 파일 중심 CLI를 먼저 제공한다.
  - 산출물:
    - CLI bootstrap
    - option parser
    - config loader
    - JSON output contract
    - data file parser/serializer
    - `test:cli`, `test:cli:options`
  - 완료 기준:
    - `--json` stdout contract 검증 통과
    - 실패 케이스 exit code 검증 통과
    - README CLI 기본 사용 예시 작성
- [x] M2: Node.js adapter와 모델 경로 resolver를 추가한다.
  - 산출물:
    - `CliInputAdapter`
    - `AnalysisStorageAdapter`
    - `ProgressReporter`
    - `ModelResolver`
    - `cv-val models`
  - 완료 기준:
    - 모델 루트 resolve 검증 통과
    - 누락 모델 오류 메시지 검증 통과
    - Node 저장 adapter overwrite/skip/fail 정책 검증 통과
- [x] M3: `analyze` 단일 영상 분석을 지원한다.
  - 산출물:
    - `FrameSourceAdapter`
    - `DetectorFactory`
    - `CoreAnalysisRunner`
    - `cv-val analyze`
  - 완료 기준:
    - mock frame source 기반 smoke test 통과
    - 최소 1개 detector/model 조합의 opt-in model smoke test 통과
    - `.cvval` 또는 detector별 결과 파일 생성 검증
- [x] M4: `batch` 분석과 AI 친화 JSON summary를 지원한다.
  - 산출물:
    - glob/directory input 처리
    - file별 status 기록
    - batch summary JSON
    - on-existing 정책
  - 완료 기준:
    - 일부 실패 batch exit code `1` 검증
    - 전체 실패 exit code `4` 검증
    - success/skipped/failed item schema 검증
- [x] M5: 문서, 테스트, 릴리스 파이프라인을 정리한다.
  - 산출물:
    - README CLI 섹션
    - JSON success/error 예시
    - supported detector/model 표
    - CI smoke test 구성
    - release note CLI breaking change 정책
  - 완료 기준:
    - 기본 검증 순서 통과
    - 문서 예시 명령이 현재 CLI option contract와 일치
    - 릴리스 노트 템플릿에 CLI 섹션 포함

# 모델 및 분석 엔진 후속 계획

모델 추가 작업이 반영된 커밋을 기준으로 분기한다. 각 모델을 검증한 뒤 플랫폼 기본값을 전환한다. 신규 엔진의 구현 계약과 검증 방법은 [분석 엔진 추가 가이드](docs/model-packages/analysis-engines.md)를 따른다.

| 분석 대상 | 웹 | 모바일 | 데스크톱 |
| --- | --- | --- | --- |
| 자세 | MediaPipe | MediaPipe | RTMPose3D |
| 공 궤적 | YOLO, TrackNet | YOLO, TrackNet | TrackNet |
| 배트 궤적 | YOLO | YOLO | YOLO |

## 브랜치별 작업

- [ ] `feat/tracknet`은 사용할 체크포인트 및 라이선스, 연속 프레임 입력과 타임스탬프 계약을 확인한다. 설치 어댑터를 추가하고 웹·모바일·Electron에서 공 후보의 좌표, 결측 프레임, 기존 편집 흐름을 비교한다.
- [ ] `feat/rtmpose3d`는 데스크톱용 체크포인트 및 런타임을 확정한다. 관절 이름·축·단위를 현재 PoseData에 매핑하고 3D 뷰, 각도·속도 및 저장 파일 호환성을 확인한다.
- [ ] `feat/platform-default-models`는 두 모델 브랜치 반영 후 시작한다. 웹·모바일은 MediaPipe / YOLO·TrackNet / YOLO, 데스크톱은 RTMPose3D / TrackNet / YOLO를 기본으로 제공한다. 기존 모델의 패키지 설치·파일 열기 호환성은 유지하며, 플랫폼별 첫 실행과 기본 모델 설치를 확인한다.
- [ ] `feat/bat-trajectory-3d`는 카메라 내부 파라미터와 배트 길이로 픽셀을 광선으로 변환해 가능한 3D 끝점을 계산한다. 배럴 두께 같은 보조 관측으로 깊이 후보를 구분하고, 보정 영상에서 재투영 오차를 검증한다. 후보를 구분할 수 없는 프레임은 모호 상태를 유지한다.
- [ ] `feat/contact-event-analysis`는 공 궤적 속도 벡터의 변화와 배트 근접 시점을 결합해 타격 후보 이벤트를 생성한다. 프레임 누락과 오탐을 검증하고 이벤트 저장·재열기를 확인한다. 타임라인 표시·수동 등록은 이벤트 계약이 안정된 뒤 범위를 결정한다.
- [ ] `feat/editor-panels`는 공·배트 보정 도구를 한 패널에서 전환할 수 있게 하고, 창 모서리·테두리·탭 배경 및 설정·닫기 아이콘을 정리한다. 브랜치 내에서 편집 통합과 디자인 변경을 분리해 검증한다.

TrackNet과 RTMPose3D는 병행할 수 있다. 플랫폼 기본값 브랜치는 두 엔진을 통합한 뒤 분기한다. 3D 배트와 타격 이벤트는 기본 모델 전환과 병행할 수 있으며, 타격 이벤트의 첫 버전은 기존 2D 궤적으로 검증한다. 에디터 패널은 모델 브랜치와 독립적으로 진행한다.
