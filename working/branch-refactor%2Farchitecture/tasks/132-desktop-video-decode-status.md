# 데스크톱 영상 디코딩 자원 표시

## Goal

- 데스크톱 및 브라우저 영상 로딩/분석 상태에 실제 디코더, 디코딩 장치 확인 수준, 프레임 출력 방식을 표시한다.

## Plan

- [x] 1. 데스크톱 영상 세션의 실제 디코더 선택과 fallback 경로를 확인한다.
- [x] 2. 사용 장치 및 출력 형식 메타데이터를 GUI까지 전달하고 모달 문구를 수정한다.
- [x] 3. 변경 범위의 lint와 데스크톱 빌드를 검증한다.
- [x] 4. 검증 결과와 남은 플랫폼 제약을 기록하고 작업 색인을 갱신한다.

## Progress

- Electron desktop은 Rust가 아닌 JS native video-source를 사용한다. 우선 MediaBunny `VideoSampleSink` decoder를 시도하고 실패하면 WASM FFmpeg 경로로 fallback한다.
- 두 데스크톱 경로는 모두 CPU 소프트웨어 디코딩으로 RGB24 프레임과 PTS를 캐시에 기록한다. 가속 사용은 구현하지 않았고 디코더 장치 정보도 이전 metadata에 없었다.
- 브라우저 core는 MediaBunny `CanvasSink`에서 ImageBitmap을 만들며, WebCodecs가 선택한 CPU/GPU 장치를 공개하지 않아 장치 정보를 알 수 없다.
- GUI의 잘못된 기본값 `WebCodecs / MediaBunny`를 제거하고 backend/device/output metadata를 받은 경우만 decoder 문구를 표시한다. CPU·RGB24 cache 또는 장치 unknown·ImageBitmap 형태로 표시한다.
- 데스크톱 main process에서 MediaBunny 또는 WASM decoder를 통해 받은 `backend`, `CPU`, `RGB24 cache` metadata를 Electron API 세션에 유지해 renderer까지 전달한다.
- 분석 진행 중에도 영상 정보가 보이도록 처리 단계에 대한 제한을 제거했다.

## Decisions

- 플랫폼 API가 가속 자원 선택을 공개하지 않는 경우 `장치 확인 불가`라고 표시한다. GPU 사용 여부를 추측하지 않는다.
- 데스크톱 decoder metadata는 기존 video session contract를 확장해 전달한다. Rust decoder로 전환하거나 하드웨어 가속을 구현하는 것은 별도 범위다.

## Pending

- 데스크톱 화면에서 실제 영상 처리 중 문구 확인은 Electron 앱을 직접 실행해 수동 검증하지 않았다.

## Issues

- 현재 WebCodecs/CanvasSink와 MediaBunny API는 이 코드 경로에서 실제 하드웨어 디코딩 장치를 알려주지 않는다. 실제 가속 표기를 원한다면 decoder 선택/계측 기능이 추가로 필요하다.

## Change Log

- 2026-12-04 — 데스크톱의 WebCodecs 기본 표기를 추적하고, 실 decoder/backend/device/output 정보를 상태 문구에 연결했다.
- 2026-12-04 — 변경 파일 ESLint, locale JSON parse, `git diff --check`, `npm run build:electron` 통과. 네이티브 runtime 준비는 registry 접근 재시도 후 성공했다. 데스크톱 UI를 직접 실행한 수동 검증은 하지 않았다.
