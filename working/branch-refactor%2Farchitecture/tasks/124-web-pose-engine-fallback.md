# 웹 Pose Wasm 엔진 실패 복구

## Goal

- 웹 Pose 분석에서 GPU Wasm 엔진 초기화가 실패해도 CPU Wasm 엔진으로 자동 전환하고, CPU에서도 실패하면 GPU/CPU 초기화 원인을 구분해 표시한다.

## Plan

- [x] Safari에서 실패 모델과 브리지의 오류 생성 지점을 확인한다.
- [x] GPU 엔진 초기화 실패 시 CPU Wasm 엔진으로 재시도하고 실패 단계를 오류에 포함한다.
- [x] macOS 웹 빌드를 실행해 변경 코드가 번들링되는지 확인한다.
- [ ] 기존 Safari 실패 화면에서 분석이 끝까지 완료되는지 확인한다.

## Progress

- 현재 사용자 Safari의 CV-Val 페이지에서 `MediaPipe Pose Full` 분석 실패를 확인했다.
- `pose-wasm-bridge.c`는 MediaPipe 엔진의 실패를 `POSE_ENGINE_FAILED: Pose engine operation failed`라는 고정 오류로 축약한다.
- `createInstance`는 WebGL host를 만들 수 있으면 GPU 엔진 초기화만 시도하고 CPU 대체 경로가 없었다. GPU 초기화 실패 후 CPU 엔진으로 재시도하도록 변경했다.
- 초기화 오류와 프레임 처리 오류를 별도 문맥으로 감싼다. GPU 및 CPU 초기화가 모두 실패하면 두 오류를 함께 표시한다.
- Safari에서 같은 영상으로 첫 재시도했을 때 `Pipeline worker failed`가 발생했다. worker `error` 이벤트의 메시지와 파일/행/열 위치도 노출하도록 보완했다.
- 변경 후 Safari에서 재분석했으나 `모델 로드 중... : 0 / 52`에서 진행되지 않았고, 확인 시점까지 완료 또는 새 오류가 나타나지 않았다. 실제 fallback 성공과 분석 복구는 검증되지 않았다.
- `npm run build:web` 종료 코드 0으로 성공했다. 브라우저 재현은 여전히 미완료다.

## Decisions

- GPU engine은 선택 가속 경로다. 초기화가 실패하면 동일 package의 CPU Wasm engine을 사용한다.
- 현재 단계에서는 GPU 프레임 처리 중간 실패 후 CPU로 세션을 바꾸지 않는다. 이미 처리된 프레임 tracker 상태를 CPU 세션에 재현하지 않고 전환하면 분석 결과가 달라질 수 있다.

## Pending

- Safari 모델 로드가 `0 / 52`에서 멈춘 원인을 확인하고, 실제 분석 완료 또는 명확한 오류를 재현한다.

## Issues

- Docker daemon 접근이 거부되어 `pose-wasm-bridge.c`/MediaPipe native-to-Wasm 바이너리를 재빌드할 수 없다. 따라서 내부 MediaPipe status message는 아직 노출하지 않고, JS host의 실패 단계 및 fallback 진단만 개선했다.

## Change Log

- 2026-12-03 — Safari에서 보고된 웹 Pose 엔진 실패 조사 및 GPU-to-CPU 초기화 fallback 구현.
- 2026-12-03 — 웹 빌드 성공. Safari 재분석이 모델 로드 `0 / 52`에서 정지해 실제 복구 검증은 보류.
