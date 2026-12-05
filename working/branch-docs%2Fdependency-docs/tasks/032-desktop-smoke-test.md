# Desktop smoke test의 WebGPU 초기화 실패 수정

## Goal

- GPU 어댑터가 없는 환경에서 Electron 영상 분석을 실행한다.

## Plan

- [x] Electron과 CLI의 ONNX Runtime 실행 경로를 비교한다.
- [x] GPU 초기화 충돌 시 Desktop 분석을 CPU에서 재시도하도록 수정한다.
- [x] 로컬에서 Desktop smoke test와 재시도 경로를 검증한다.

## Progress

- 첨부 로그에서 WebGPU 어댑터 초기화 중 서비스 프로세스가 종료된 것을 확인했다.

- macOS arm64에서 Electron 번들, Node 타입 검사 및 Desktop smoke test가 통과했다. GUI 실행은 샌드박스 밖에서 검증했다.
- 첫 분석 요청에서 동일한 어댑터 오류와 SIGABRT를 발생시키는 임시 서비스로 재현했다. 재시작된 실제 Rust 서비스가 CPU로 추론했고, 연속 요청과 기존 취소·오류 후 복구 검사도 통과했다.

## Decisions

- CLI는 분석 워커를 별도로 실행하지만 Electron은 지속 실행되는 서비스에 요청한다. Electron 클라이언트에서 어댑터 초기화 오류로 종료된 캐시 분석만 한 번 재시도한다. 그 클라이언트의 후속 서비스 실행에서도 기존 ONNX Runtime CPU 모드를 사용한다.

## Pending

- 없음.

## Issues

- Linux x64의 Xvfb 환경과 분석 중 모델 목록 요청 오류는 [배포 전 점검 목록](../../../pre-release.md)에 기록했다.

## Change Log

- 2026-12-06 — 작업 시작

- 2026-12-06 — 후속 작업에서 Electron 재시도를 [Rust service 내부 CPU 재시도](033-service-cpu-fallback.md)로 옮겼다.
