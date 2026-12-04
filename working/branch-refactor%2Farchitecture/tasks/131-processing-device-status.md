# 처리 장치 상태 문구 표시

## Goal

- CLI와 GUI에서 모델 처리 및 영상 처리에 쓰이는 장치/실행 경로를 진행 문구와 함께 표시한다.

## Plan

- [x] 1. CLI·GUI의 분석 진입점, 진행 상태, provider/디코더 선택 경로를 확인한다.
- [x] 2. CLI 시작 문구와 프레임 진행 게이지에 장치 정보를 연결한다.
- [x] 3. 공통 GUI에 모델·영상 처리 장치 문구를 연결하고 한/영 문구를 추가한다.
- [x] 4. 변경 범위의 실행 오류를 확인하고 작업 기록을 완료한다.

## Progress

- CLI의 `analyzePipeline`은 네이티브 영상 디코더와 worker에서 ONNX Runtime 세션을 열지만 진행 콜백은 프레임 수만 전달한다.
- GUI의 공통 `VideoProcessorModal`은 legacy 처리기와 apps 파이프라인 상태를 함께 표시한다. 브라우저 파이프라인 provider 순서는 WebGPU, WebGL, WASM이며 decoder는 MediaBunny 또는 WASM fallback이다.
- CLI 시작 문구에 ONNX Runtime Web WASM CPU 추론과 CPU/software 영상 디코딩 경로를 적고, 프레임 처리 중 stderr에 진행 게이지를 갱신한다. 제한 프레임 수를 지정하면 비율 게이지를, 미지정이면 순환 게이지와 처리 프레임 수를 표시한다. `--quiet`는 기존대로 로그와 게이지를 숨긴다.
- GUI 공통 상태 문구는 모델 로딩/분석 중 선택된 WebGPU, WebGL 또는 WASM provider를 표시한다. 영상 처리 단계와 모델 처리 단계에 video backend가 있으면 MediaBunny/WebCodecs 등의 경로도 함께 표시한다.
- `VideoCore.analysis.onProgress`에 provider를 실어 실제로 처리 중인 provider가 표시되며, 실패 후 재시도 시 새 provider 값으로 갱신된다. 한/영 locale 키를 추가했다.
- 실제 GUI WebGPU/WebGL provider 선택은 `runBrowserPipeline` 내부에서 결정되므로 현 상태 콜백에는 전달되지 않는다. 영상 디코더 경로도 GUI MediaBunny 추상화에서 실제 하드웨어 사용 여부를 보고하지 않는다.
- 네이티브 CLI `onnx.rs`는 GPU 우선 세션 정책 후 CPU 폴백을 구현하지만 실제 세션 EP를 반환하는 API는 확인되지 않았다. CLI 표시에는 발견 가능한 EP/선택 정책을 사용하며 실제 노드별 GPU 실행을 단정하지 않는다.
- CLI 제품 경로는 이번 조사 결과 ONNX Runtime Web WASM CPU backend를 사용하며, ONNX Runtime Web provider 경로를 표시한다. 영상 decode는 MediaBunny 또는 WASM 경로다.

## Decisions

- 출력은 실제 코드에서 확인 가능한 실행 provider/backend와 정책을 구분해 표현한다. 디코더가 GPU 사용을 공개하지 않으면 CPU/software 또는 확인 불가로 과장 없이 표기한다.
- GUI 메시지는 legacy와 apps 경로가 공유하는 status locale 및 `VideoProcessorModal`에 추가한다.
- 2·3단계 시각적 표현 차이는 [배포 전 점검 목록](../../../pre-release.md)에 연결한다.

## Pending

-

## Issues

- 웹 파이프라인의 선택 provider를 진행 UI로 전달하는 별도 콜백이 필요하다. GUI 영상 디코딩의 실제 가속 장치 정보는 현재 MediaBunny 경로에서 노출되지 않는다.
- 브라우저 decoder backend는 현재 코드상 MediaBunny/WebCodecs 경로만 알 수 있고, 해당 경로 내부에서 GPU가 쓰였는지 여부는 판정하지 않는다. UI 문구는 `Video processing: webcodecs` 등 경로 정보를 제공하며 하드웨어 사용을 보장하지 않는다.
- GUI legacy model adapter는 실제 backend 조회가 없으므로 모델 처리 중 기본 표기를 GPU로 추정하지 않고 기존 status만 보인다. 현재 공통 modal에서 쓰는 browser v3 pipeline은 provider를 표시한다.
- GUI 처리 장치와 provider 교체 흐름에 대한 전용 UI 상호작용 테스트는 실행하지 않았다. 앱 로케일 및 시각적 표시는 각 플랫폼 배포 점검에서 확인한다 ([배포 전 점검 목록](../../../pre-release.md)).

## Change Log

- 2026-12-04 — 처리 장치 문구 요청을 위한 작업 기록과 계획을 작성했다.
- 2026-12-04 — CLI WASM CPU/provider와 진행 게이지, GUI 브라우저 provider 전달 및 영상 backend 메시지를 구현했다. CLI 빌드, 변경 파일 ESLint, locale JSON 파싱을 통과했다. 전체 `tsc --noEmit`에는 기존 경로 별칭/타입 오류가 다수 있고 이번 변경 파일에서 발생한 오류는 수정 후 변경 범위 검색 결과 남지 않았다.
