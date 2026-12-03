# 데스크톱 Pose Wasm trap 조사

## Goal

- 데스크톱 `analysis:run`에서 발생하는 Pose Wasm backtrace의 실행 단계를 확인하고 원인과 가능한 수정 범위를 판별한다.

## Plan

- [x] Electron IPC에서 Rust Wasm pipeline까지 예외 전달 경로를 확인한다.
- [x] Lite/Heavy 패키지 엔진 차이와 공통 Wasmtime 자원 제한을 비교한다.
- [x] 프레임 캐시와 Wasm 경계에서 batch 동시 처리 여부를 확인한다.
- [x] 다음 재현에서 trap 종류 및 init/process 단계를 오류에 표시한다.
- [ ] trap 종류 및 초기화/프레임 처리 경계를 특정해 Heavy 분석을 재현한다.
- [ ] 원인을 수정하고 최소 검증하거나, 재현 조건과 외부 차단 요인을 기록한다.

## Progress

- 사용자 보고 오류는 `analysis:run`에서 넘어온 Wasmtime Wasm backtrace이며 UI의 일반 오류 문구가 아니다.
- Electron IPC는 Rust CLI 요청 오류를 그대로 reject로 반환한다. Rust `WasmBackend::invoke`는 `cv_init`/`cv_process` Wasmtime trap을 `to_string()`으로 전달한다.
- 데스크톱 구현은 GPU engine 경로를 쓰지 않고 CPU engine을 실행한다. 따라서 웹에서 추가한 GPU-to-CPU fallback은 이 오류 경로에 영향을 주지 않는다.
- 사용자 추가 정보: 이 오류는 `MediaPipe Pose Heavy`에서만 발생한다.
- Lite와 Heavy의 nested `backend.wasm` SHA-256은 둘 다 `bf67c604…a141d`, CPU `pose-engine.wasm` SHA-256은 둘 다 `bbc015f0…c8a1`로 동일하다. Rust Wasm host도 공통으로 Wasmtime 메모리를 512 MiB, 호출 fuel을 50,000,000,000으로 제한한다.
- 따라서 패키지별 브리지/CPU 엔진 차이보다는 Heavy task 모델의 초기화 또는 추론 중 자원 한도에 걸리는 가능성이 우선 후보지만, 현재 보고된 backtrace에는 trap 종류와 `cv_init`/`cv_process` 구분이 없어 확정할 수 없다.
- 프레임 경로는 `FrameCache::wait_next`가 한 프레임만 읽고 `WasmPipeline::analyze_cache`가 `backend.process`를 동기 호출한 뒤 다음 프레임으로 넘어간다. Wasm bridge의 메모리 복사는 host 호출 안에서 동기적으로 한 번에 이뤄진다. Desktop에서 여러 프레임을 묶어 Wasm에 동시에 전달하지 않는다.
- Desktop `wasm_bridge`는 `engine_is_gpu()`에 항상 0을 반환하며 CPU `pose-engine.wasm`을 선택한다. 해당 경로에는 프레임을 GPU로 전송하는 단계가 없다.
- Wasm backend 호출마다 500억 fuel을 새로 설정하므로 제한은 분석 전체가 아니라 init 또는 프레임 한 번의 실행 예산이다. engine과 bridge의 선언 메모리 상한 합은 검증 단계에서 최대 8192 pages(512 MiB)로 제한된다.
- `WasmBackend::invoke`가 Wasmtime trap의 종류와 `initialization`/`frame processing` 단계를 오류에 포함하도록 바꿨다. 자원 한도는 trap 분류 전까지 변경하지 않는다.
- 로컬 CLI service로 32×32 합성 프레임의 Heavy 분석을 시도했으나 90초 안에 결과가 없어 재현을 중단했다. 이 입력/환경에서 Heavy 재현 결과는 미확정이며 Lite 대조 호출도 완료되지 않았다.

## Decisions

- 실제 실행 단계가 확정되기 전에는 Wasm ABI나 패키지 파일을 변경하지 않는다.

## Pending

- Heavy task 모델의 초기화/프레임 처리 중 어느 호출이 trap되는지 재현 근거를 확보한다.

## Issues

- 사용자 오류 문자열에는 trap kind(예: unreachable, memory out of bounds)와 `cv_init`/`cv_process` 구분이 없다.
- 32×32 합성 프레임 재현 호출이 90초 안에 종료되지 않았다. 실제 비디오를 사용한 데스크톱 비교는 미검증이다.

## Change Log

- 2026-12-03 — 데스크톱 Pose Wasm trap 조사 시작.
- 2026-12-03 — Heavy 단독 오류 조건 반영. Lite/Heavy CPU Wasm 엔진이 동일함과 공통 512 MiB/fuel 제한을 확인; 리소스 한도 가설은 미확정.
- 2026-12-03 — Desktop 프레임 처리가 cache에서 1장씩 순차 실행되며 Wasm 전달도 동기 처리임을 확인. batch/병렬 전송 가설은 현재 코드 경로와 맞지 않음.
- 2026-12-03 — Wasmtime trap 원인과 init/process 단계를 오류에 포함하도록 보완; `cargo check --lib` 성공. 실제 Heavy 재실행으로 판별하는 단계는 미완료.
