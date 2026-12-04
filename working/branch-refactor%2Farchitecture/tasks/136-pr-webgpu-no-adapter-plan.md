# PR 분석 검증의 WebGPU 어댑터 오류 원인 분석 및 계획

## Goal

- Ubuntu PR 검증에서 Rust CLI가 ONNX Runtime WebGPU execution provider 초기화 중 종료되는 원인을 확인하고, CPU 전용 검증으로 안정화할 수정 계획을 기록한다.

## Plan

- [x] 1. PR workflow와 CLI 분석 검증의 실행 경로 및 ONNX 제공자 설정을 확인한다.
- [x] 2. 오류 메시지와 전체 로그를 대조해 직접 원인과 미확정 세부사항을 구분한다.
- [x] 3. 수정·최소 검증 단계를 계획하고 브랜치 작업 기록을 갱신한다.

## Progress

- 전체 로그상 최초 실패 테스트는 `test:cli:analyze`다. `build:cli`가 Linux x64 네이티브 CLI를 성공적으로 빌드하고 `verify-cli-analyze.mjs`가 실제 분석을 시작한 뒤 실패했으므로 빌드나 FFmpeg 준비 문제가 아니다.
- 검증 스크립트는 `out/cli/cv-val analyze`를 호출한다. `scripts/build-cli.mjs`는 Rust `backend/rust/native` CLI와 `out/native/libonnxruntime.so`를 복사하므로 해당 테스트는 Rust CLI다. JS CLI ONNX adapter는 WASM만 지정하며 이번 실패 경로가 아니다.
- `build-native.mjs`는 `onnxruntime-node@1.31.1` 배포물에서 Linux x64 `libonnxruntime.so.1`을 가져와 CLI 옆에 복사한다. Rust `ort 2.0.0-rc.13`이 이 공유 라이브러리의 ONNX Runtime API를 로드한다. 로그의 `onnxruntime::webgpu::WebGpuContext`와 Dawn/Vulkan 메시지는 이 런타임 안의 WebGPU EP가 adapter 초기화를 시도했음을 나타낸다.
- Rust의 `AutoDevicePolicy::PreferGPU`가 가속 장치/EP를 자동 탐색할 때 WebGPU EP 초기화가 호출됐다. adapter 없음 오류는 `Session::builder().commit_from_memory()`가 반환하는 recoverable 오류가 아니라 런타임 `terminate`로 끝났고, 그래서 `onnx.rs`의 `Err` 분기 CPU 재시도는 실행되지 못했다. 이는 Rust가 WebGPU API를 직접 호출했다는 뜻은 아니다.
- 로그만으로 Linux x64 공유 라이브러리의 WebGPU EP 포함·등록 경로까지는 드러나지 않는다. 다만 실패 테스트, 실행 바이너리, ORT WebGPU 초기화 중 abort, CPU fallback 미도달은 전체 로그와 저장소 호출 경로로 확인된다.

## Decisions

- `ort 2.0.0-rc.13`은 `AutoDevicePolicy::PreferCPU`를 공식 제공하며 이는 CPU 기반 accelerator를 선호하고 CPU fallback을 보장하는 정책이다. PR 검증에 CPU-only 선택을 명시하는 것이 우선 수정안이다.
- 실제 CPU-only 보장을 위해선 auto-selection보다 `Environment::devices()`에서 `CPUExecutionProvider` 장치만 골라 `with_devices`로 세션을 만드는 것이 명확하다. PR 테스트만 해당 경로를 택하도록 설정을 전달하고 일반 CLI의 GPU 우선 정책은 보존한다.
- `PreferGPU`의 목적은 제품 GPU 가속이며, 실패 시 CPU 재시도는 recoverable 오류에만 동작한다. 이 런타임의 WebGPU 초기화는 프로세스를 abort하므로 해당 retry에 의존하지 않는다.
- `build-native.mjs`가 Linux용으로 가져오는 ONNX Runtime 라이브러리의 WebGPU EP 포함 여부/공급 경로는 추가 확인 대상이다. 우선 CPU-only test 정책으로 PR을 안정화하고, 불필요한 provider 제거는 독립적인 런타임 의존성 변경이므로 별도 근거와 승인 전에는 계획하지 않는다.
- 검증은 CPU 장치만 등록된 대표 실제 CLI 분석 성공 및 기존 설정 보존을 확인한다. Linux x64 재현은 로컬 macOS에서 실행할 수 없는 환경 제한으로 기록한다.

## Pending

- 원인 분석과 수정 계획 완료. 구현은 별도 요청에서 수행한다.

## Issues

- 로컬은 macOS arm64라 동일 Linux x64 런타임을 재현할 수 없다. 첨부 로그에는 라이브러리 출처 버전과 플랫폼은 나타나지만 WebGPU EP가 라이브러리에 포함된 구체적 경로는 나타나지 않는다.

## Change Log

- 2026-12-04 — PR 검증의 WebGPU adapter 오류 계획을 작성하고 전체 로그를 통해 Rust CLI, ONNX Runtime WebGPU 초기화 종료 및 CPU fallback 미도달 원인을 확인.
