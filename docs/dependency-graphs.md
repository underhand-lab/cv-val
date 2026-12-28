# 프론트엔드와 백엔드 의존성

화살표는 의존하는 쪽에서 사용하는 대상으로 향합니다. 점선은 프로세스 간 호출이나 워커 실행 경계를 나타냅니다. 그래프에는 주요 내부 모듈과 실행 경로에 필요한 직접 의존성을 표시합니다.

## 프론트엔드

```mermaid
flowchart TD
    Vite["Vite · Web 빌드"] --> UI["공유 React 앱 · frontend/shared"]
    Mobile["Capacitor · iOS/Android WebView"] --> UI
    Desktop["Electron renderer"] --> UI

    UI --> React["react / react-dom / react-router-dom"]
    UI --> App["제품 화면과 작업 공간 · shared/apps/pages / workspace"]
    App --> Commands["워크스페이스 명령 · apps/workspace/commands"]
    Commands --> Compat
    Commands -->|공유 파일 열기 계약| Preload
    Preload -.->|워크스페이스 경로 해석| Main
    App --> Analysis["v3 결과 변환 · apps/workspace/results"]
    Analysis --> Compat["브라우저 파일 호환 · cv-val-ui/compat"]
    App --> Compat
    App --> Modules["내장 패널 · assets/modules"]
    Modules --> Plugins["영상 및 편집 확장 · assets/modules"]
    Plugins --> OverlayJson["외부 오버레이 정의 검증 · Ajv"]
    Plugins -.->|"PluginRunnerContext로 누락 플러그인 실행 요청"| App
    Modules --> GUI
    App --> GUI["분석 UI와 패널 레이아웃 · shared/packages"]
    GUI --> PanelLayout["@underhand-lab/panel-layout"]
    App --> Common["공유 UI와 계약 · shared/shared"]
    App --> Nav["플랫폼별 내비게이션 · web / desktop / mobile"]
    App --> Core["JS 분석 데이터와 계약 · cv-val/core"]
    GUI --> Core

    App -->|Web / Mobile| Browser["Browser core · shared/apps/browser-analysis"]
    Browser --> Media["MediaBunny / WebCodecs"]
    Browser --> OPFS["OPFS 프레임 저장 · browser-analysis"]
    Browser --> BrowserPipeline["브라우저 분석 실행 · browser-pipeline"]
    BrowserPipeline --> ModelStorage["모델 관리·저장 · apps/models"]
    BrowserPipeline -.-> Worker["브라우저 pipeline worker · Mobile 인라인 실행"]
    Worker --> ORT["ONNX Runtime Web · WebGPU / WebGL / WASM"]
    Worker --> Pipeline["공유 JS v3 pipeline · backend/javascript"]

    App -->|Desktop| DesktopVideo["Desktop VideoCore · cv-val-ui/gui"]
    DesktopVideo --> Preload["Electron preload bridge"]
    Preload -.->|공통 영상·분석 IPC 계약| Main["Electron main"]
    Main -.-> Rust["Rust 분석 서비스"]
    Main -.-> NodeWorker["Node.js desktop worker"]
```

공유 React 진입점은 [main.tsx](../frontend/shared/src/main.tsx)입니다. Web과 Mobile의 [Vite 설정](../vite.config.ts)과 Desktop의 [Electron 빌드 설정](../electron.vite.config.ts)이 같은 렌더러를 구성합니다. 플랫폼별 비디오 실행 경로는 [useAppLogic](../frontend/shared/apps/workspace/hooks/useAppLogic.ts)에서 선택합니다.

공유 렌더러는 `@underhand-lab/panel-layout`과 `@underhand-lab/panel-layout/style.css`를 번들링합니다. CV-Val은 공개 릴리스의 npm 배포 파일을 설치합니다. [panel-layout 릴리스](https://github.com/underhand-lab/panel-layout/releases)

워크스페이스의 헤더 및 설정 검색, 기존 작업 버튼은 공유 명령 실행기를 호출합니다. Electron의 경로 지정 불러오기는 preload의 파일 계약으로 경로를 확인하고 기존 분석 파일 및 비디오 세션을 엽니다. Web과 Mobile은 파일 선택기를 사용합니다.

## 백엔드

```mermaid
flowchart TD
    CLI["독립 CLI · cv-val"] --> Native["Rust · cvval-native"]
    Main["Electron main"] -.->|service 모드| Native
    Main -.->|frame-service 모드 · 저장되지 않은 프레임| Native
    Main -.->|Node.js 워커 실행| Adapter["JS CLI 어댑터 · desktop-worker"]

    Native --> FFmpeg["ffmpeg-next · 영상 디코딩"]
    Native --> NativeOrt["ort · ONNX Runtime 동적 로딩"]
    Native --> Wasm["wasmi / wasmtime / wasmparser · Wasm"]
    Native --> Storage["serde / serde_json / sha2 / jsonschema / zip / fs4"]

    Legacy["JS 레거시 분석 어댑터"] --> Detectors["YOLO 검출기 및 결과 타입 · cv-val/detectors"]
    Main --> NodeModels["Node 모델 저장·다운로드·ZIP · models/node"]
    Adapter --> NodeModels
    NodeModels --> SharedModels
    Adapter --> Video["mediabunny / @mediabunny/server · 영상 입력"]
    Adapter -.-> NodePipeline["Node.js pipeline worker"]
    NodePipeline --> WebOrt["onnxruntime-web"]
    NodePipeline --> Pipeline["공유 JS v3 pipeline"]
    BrowserWorker["프론트엔드 pipeline worker"] --> Pipeline
    Pipeline --> Core["JS 분석 데이터와 계약 · cv-val/core"]
    Pipeline --> SharedModels["backend/javascript/models/shared · 검증과 Wasm 유틸리티"]
```

독립 CLI 빌드는 [build-cli.mjs](../scripts/build-cli.mjs)에서 Rust 실행 파일을 `cv-val`로 패키징합니다. 같은 스크립트의 `--desktop` 경로는 JS 워커를 번들링합니다. Electron의 [모델 IPC 등록부](../frontend/desktop/electron/models/ipc.ts)는 Rust 서비스와 JS 워커를 연결합니다. Electron main과 Desktop 워커는 [Node 모델 어댑터](../backend/javascript/models/node)를 공유합니다. 공유 JS pipeline은 [모델 검증 및 Wasm 유틸리티](../backend/javascript/models/shared)를 직접 참조합니다.

## 패키지와 진입점 확인

| 범위 | 소스 |
| --- | --- |
| 프론트엔드와 JS 백엔드 패키지 및 빌드 도구 | [package.json](../package.json), [package-lock.json](../package-lock.json) |
| Rust 의존성 선언 및 잠금 파일 | [Cargo.toml](../backend/rust/native/Cargo.toml), [Cargo.lock](../backend/rust/native/Cargo.lock) |
| Web, Desktop, Mobile 진입점과 모듈 별칭 | [index.html](../index.html), [vite.config.ts](../vite.config.ts), [electron.vite.config.ts](../electron.vite.config.ts), [Capacitor 설정](../frontend/mobile/capacitor.config.ts) |
| 독립 CLI 및 Desktop 워커 빌드 | [build-cli.mjs](../scripts/build-cli.mjs) |

Web과 Desktop은 [컨테이너 섹션 검사](../backend/javascript/packages/cv-val/compat/sections.ts)를 공유합니다. Desktop의 호환 파일 캐시는 단일 `.cvval`, `.cvp`, `.cvbl`, `.cvbt`의 영상과 분석 영역을 나눠 관리합니다. 영상 처리는 기존 프레임 캐시 경로를 사용합니다. 아직 저장되지 않은 프레임은 [Desktop 프레임 선택부](../frontend/desktop/electron/session-frames.ts)가 Rust `frame-service`에서 읽습니다. 캐시 한도를 넘는 영상은 저장하지 않으며, 분석은 [Rust 순차 디코더](../backend/rust/native/src/frame_stream.rs)에서 프레임을 받습니다. [Desktop 세션](../frontend/desktop/electron/compat-sessions.ts) · [백엔드 캐시](../backend/javascript/packages/cv-val/compat/session.ts) · [브라우저 파일 어댑터](../frontend/shared/packages/cv-val-ui/compat/analysis-file-converters.ts)

TypeScript의 경로 매핑은 [Vite와 Electron Vite의 공통 별칭](../scripts/source-aliases.ts)의 기준입니다. [PR 검증](../.github/workflows/verify-pr.yml)은 분석 import 경계, Node 어댑터·브라우저·Web Worker 타입, JS·Rust의 동일 입력 검증, Web 번들과 Electron 대표 실행을 확인합니다. Electron 실행 검증은 [영상·분석 IPC 계약](../frontend/desktop/electron/video-ipc.ts)을 통해 영상 세션을 열고 분석한 뒤 닫습니다.

| 대상 | 산출물과 소비처 |
| --- | --- |
| Web | `dist/web`를 GitHub Pages에 업로드 |
| Mobile | `dist/mobile`을 Capacitor가 동기화 |
| Desktop | `out/`의 Electron 번들, JS 워커, Rust 서비스를 묶어 `dist/desktop`에 배포 아티팩트 생성 |
| 독립 CLI | `out/cli`에서 실행하고 `out/cli-package`에서 배포 |
