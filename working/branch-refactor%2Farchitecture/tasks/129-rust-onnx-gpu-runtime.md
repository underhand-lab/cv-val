# Rust ONNX GPU 런타임 공급 확인 및 보완

## Goal

- Rust ONNX 실행기가 GPU 제공자를 실제 사용할 수 있는 런타임을 지원 OS별로 공급하고, GPU 미지원 시 CPU 폴백이 명확히 동작하도록 한다.

## Plan

- [x] 1. 지원 OS·아키텍처별 `onnxruntime-node` 라이브러리의 포함 Execution Provider와 배포 조건을 확인한다.
- [x] 2. GPU 우선 선택·CPU 폴백 정책과 런타임 제공자 탐지·로그 진단 설계를 확정한다.
- [x] 3. OS별로 필요한 런타임 조달 및 패키징 경로를 계획한다. 의존성 변경이 필요하면 OS 지원·빌드 도구·런타임 파일·가속 제공자를 검토하고 승인 후 수행한다.
- [x] 4. 현재 개발 환경(macOS arm64)에서 GPU 우선/CoreML과 CPU 세션의 대표 추론을 검증한다.
- [x] 5. 현재 환경의 결과와 다른 대상 환경 검증 항목을 기록한다.

## Progress

- `backend/rust/native/src/onnx.rs`는 `AutoDevicePolicy::PreferGPU`를 지정하고 GPU 우선 세션 생성 실패 시 CPU 장치로 세션을 재생성한다.
- `scripts/build-native.mjs`는 별도 런타임 경로가 지정되지 않으면 `onnxruntime-node@1.31.1`의 플랫폼별 라이브러리를 가져온다. 해당 배포물의 GPU 제공자 포함 여부와 조건은 현재 코드만으로 보장되지 않는다.
- 따라서 GPU 우선 선택 코드는 존재하지만 GPU가 있는 모든 환경에서 GPU를 실제 선택한다고 단정할 수 없다.
- ONNX Runtime Node.js 공식 배포표 기준 기본 사전 빌드 GPU 제공자는 다음과 같다: Windows x64/arm64는 DirectML, Linux x64는 CUDA 12, macOS x64/arm64는 CoreML. Linux arm64와 그 밖의 표에 없는 조합은 CPU만 명시돼 있다. WebGPU는 실험적이며 이 Rust `ort` 실행 경로에서 쓸 수 있는 제공자로 간주하지 않는다.
- 중요한 예외: `scripts/build-native.mjs`의 `npm install` 인수에 `--ignore-scripts`가 포함되어 있다. Node 패키지는 Linux x64 CUDA 제공자 바이너리를 기본 사후 설치 단계에서 별도로 설치한다고 안내하므로, 이 빌드 경로는 그 설치 단계를 생략한다. 현재 스크립트는 기본 `libonnxruntime.so.1`을 복사할 뿐 CUDA 제공자 바이너리를 가져오지 않는다. 따라서 현재 Linux x64 산출물에서 CUDA 사용은 보장되지 않으며, 실제 포함 여부는 별도로 검사해야 한다.
- Windows/macOS의 표는 Node.js 배포 사전 빌드에서의 제공자 지원을 나타내며, 프로젝트가 실제 복사하는 DLL/dylib가 해당 제공자를 포함하는지와 Rust `ort` 자동 장치 선택이 실제 세션에 그 제공자를 적용하는지는 별개의 검증 대상이다.
- `ort 2.0.0-rc.13`의 `AutoDevicePolicy::PreferGPU` 문서는 GPU가 있으면 GPU를, 없으면 CPU를 선호하는 정책으로 정의한다. 현재 코드는 이 정책으로 세션 생성이 실패하면 발견된 `CPUExecutionProvider` 장치를 지정해 다시 세션을 만든다.
- `Environment::devices()`는 런타임이 열거한 EP 장치를 제공하므로 EP 이름을 실행 전 진단할 수 있다. 이는 EP가 등록/발견됐다는 근거이지 특정 세션이 GPU를 사용했다는 증거는 아니다.
- API에서 선택 정책은 지정하지만 세션 생성 이후 실제 세션의 선택 장치나 각 노드 실행 EP를 직접 조회하는 코드는 확인하지 못했다. `ort`는 ONNX Runtime profiling 활성화와 종료 API를 제공하므로, 진단 실행에서 프로파일 JSON의 노드별 provider 필드를 확인하는 방식을 실제 실행 여부 검증 경로로 삼는다. 일반 실행에서는 프로파일 파일을 항상 생성하지 않는다.
- 런타임은 OS별 번들로 조립하는 방향을 권장한다. 기존 `out/native/<실행파일> + ONNX Runtime` 구조는 유지하되, 필요한 경우 EP 플러그인과 동적 로딩 파일을 같은 디렉터리에 추가하고 CLI/Electron 패키징에 포함한다. 소스 URL·버전·해시를 고정해 다운로드된 바이너리의 재현성과 출처를 확인한다.
- OS별 계획: macOS x64/arm64는 ONNX Runtime CoreML 포함 빌드를 공급하고 OS의 CoreML/Metal 프레임워크를 사용한다. Windows x64/arm64는 DirectML 포함 빌드와 필요한 EP/DirectML 배포 파일을 앱에 함께 넣고, 지원 Windows 버전 및 DX12 장치·드라이버 조건을 문서화한다. Linux x64는 ORT 1.31 계열과 호환되는 CUDA EP 번들을 별도로 공급하고 NVIDIA 드라이버 및 CUDA/cuDNN 런타임 호환 조건을 명시한다. Linux arm64는 현재 공식 Node 사전 빌드 표에서 GPU EP 지원을 찾지 못했으므로 CPU로 지원한다.
- Linux CUDA는 단순히 `--ignore-scripts`를 제거하는 것만을 공급 설계로 확정하지 않는다. 기존 사후 설치는 외부 다운로드 및 파일 복사 동작을 수반하고, 저장소 의존성 정책상 공급 바이너리의 버전·플랫폼·체크섬·런타임 요건을 먼저 고정해야 한다. 우선은 공식적으로 배포된 CUDA EP 바이너리를 빌드 단계에서 명시적으로 취득·검증·패키징하는 안으로 계획한다. ONNX Runtime 1.31.0에 맞춰 공개된 CUDA Plugin EP는 runtime minor/patch 호환성과 contributed-op schema를 실제 검증 전까지 1.31.1과 호환된다고 가정하지 않는다.
- 현재 단일 라이브러리 복사 경로는 GPU EP 부속 라이브러리를 전달하지 못한다. 구현 시 `scripts/build-native.mjs`의 런타임 수집, `scripts/build-native-cli.mjs`의 CLI 복사, Electron `extraResources`를 모두 런타임 번들 기준으로 정리해야 한다. `CV_VAL_ORT_LIBRARY` 사용자 지정 경로는 GPU 지원 여부가 확인되지 않은 사용자 제공 런타임으로 취급하고, EP 보장 범위 밖임을 진단한다.
- 단계 4 macOS arm64 검증: 현재 `out/native/libonnxruntime.dylib`에서 EP 장치 열거 시 CPU, WebGPU, CoreML GPU 및 NPU가 보고됐다. `yolo11n-ball` 대표 모델의 `PreferGPU` 세션 생성·추론은 `TMPDIR=/private/tmp/cvval-runtime-temp` 환경에서 성공했고, ORT profiling trace에 `CoreMLExecutionProvider`와 `CPUExecutionProvider`가 모두 나타났다. 이는 CoreML GPU/NPU가 일부 노드에 적용됐음을 확인하지만 전체 모델이 GPU에서 실행된다는 뜻은 아니다.
- 동일 런타임에서 CPU 장치만 지정한 세션도 같은 모델 추론에 성공했고 trace에 `CPUExecutionProvider`가 확인됐다. 저장소의 실제 `OnnxSession::open` 경로도 기본 임시 경로에서 CoreML 세션 생성이 실패했을 때 CPU 폴백 후 추론에 성공했다.
- 임시 경로를 지정하지 않은 CoreML 세션 시도는 `Failed to create a working directory appropriate for URL: file:///var/folders/.../T/`로 실패했다. `TMPDIR`를 지정하면 성공했으나 원인은 확정하지 못했다. 실제 앱 배포 환경의 임시 디렉터리 권한·경로 확인이 필요하다.
- 기존 `cargo test --test onnx runs_builtin_ball_model_on_cpu`는 ONNX test 자체가 `backend/rust/native/../../public/...`에서 모델 파일을 찾지 못해 추론 전에 실패했다. 임시 진단 예제로 실제 저장소 `OnnxSession`과 대표 모델 경로를 사용해 대체 검증했다. 제품 테스트 코드는 수정하지 않았다.

## Decisions

- 이번 요청에서는 조사 결과와 실행 계획만 기록한다. 코드·의존성·런타임 패키징은 수정하지 않는다.
- 기존 작업 [Rust ONNX GPU 자동 선택](005-rust-onnx-gpu.md)은 선택 정책 구현 기록으로 유지하고, 이 계획은 실제 런타임 공급과 장치 추론 검증을 대상으로 한다.
- 정상 세션 정책은 GPU 우선 자동 선택이며, GPU 제공자가 없거나 GPU 세션 초기화에 실패하면 CPU 세션으로 폴백한다. 폴백 사유는 진단 가능한 형태로 남기고, CPU 세션 생성도 실패하면 두 실패 원인을 함께 반환한다.
- 진단은 `Environment::devices()`에서 발견된 EP 목록과 세션 생성 결과(자동 정책 성공 또는 CPU 폴백, 폴백 오류)를 구분해 기록한다. 실제 연산 EP 판정은 대표 모델의 ONNX Runtime profiling trace로 확인하며, EP 목록만으로 GPU 사용을 주장하지 않는다.
- 단계 3에서 GPU 런타임 번들이 확정되기 전까지는 가용 EP 매트릭스를 기대값으로만 취급한다. 배포 산출물의 탐지 결과가 기대와 다르면 GPU 활성으로 간주하지 않는다.
- 배포 번들은 플랫폼별로 빌드하며, 모든 OS에 하나의 런타임 바이너리를 강제하지 않는다. Cargo 의존성 추가·교체 없이 기존 동적 ONNX Runtime 로딩 방식을 확장할 수 있는지 우선 검토한다.
- GPU 실행 지원 범위는 Linux x64 CUDA, Windows DirectML, macOS CoreML을 목표로 하되, 각 조합의 배포 아티팩트·API 호환·드라이버 조건이 검증되기 전까지 제품 지원으로 표시하지 않는다. Linux arm64는 현 단계에서 CPU-only 목표다.
- 모든 EP 번들 파일은 공급원, 정확한 버전, 라이선스, 체크섬, 대상 플랫폼/아키텍처 및 필요 시스템 런타임을 기록하고 배포 검증에서 포함 여부를 확인한다.
- macOS 테스트에서 확인된 CoreML 임시 디렉터리 문제의 원인은 별도 진단으로 분리한다. 환경변수 변경을 제품 기본값으로 반영하지 않으며, 배포 환경에서 재현 여부를 먼저 확인한다.

## Pending

- 단계 1–3 완료. 실제 복사 런타임별 제공자 포함 여부와 OS별 번들의 생성·패키징은 미구현이다.
- 현재 개발 환경의 GPU 우선/CoreML 추론, CPU 강제 추론, CoreML 실패 시 CPU 폴백을 확인했다. 본 작업 범위는 완료했다.
- 실제 GPU 없는 장치와 Windows/Linux GPU 번들 검증, 기본 macOS 임시 경로에서 CoreML 세션 생성 실패 원인 확인은 [배포 전 점검 목록](../../../pre-release.md)으로 이관했다.

## Issues

- 타 OS·아키텍처별 EP 번들과 CoreML 임시 디렉터리 검증은 [배포 전 점검 목록](../../../pre-release.md)에서 관리한다.

## Change Log

- 2026-12-03 — 기존 GPU 우선 선택 구현과 실제 GPU 런타임 공급 상태를 구분해 후속 계획 작성.
- 2026-12-03 — 1단계 완료. 공식 Node.js 배포 매트릭스와 `--ignore-scripts`가 Linux CUDA EP 설치에 미치는 영향을 기록.
- 2026-12-03 — 2단계 완료. GPU 우선·CPU 폴백 정책, 가용 EP 탐지와 실제 노드별 실행 제공자 진단을 분리해 기록.
- 2026-12-04 — 3단계 완료. macOS CoreML, Windows DirectML, Linux x64 CUDA 및 Linux arm64 CPU 런타임의 조달·패키징 방향과 승인·검증 조건을 기록.
- 2026-12-04 — 4·5단계 완료. 현재 macOS arm64에서 CoreML GPU 우선 추론, CPU 강제 추론, CoreML 초기화 실패 후 CPU 폴백을 확인하고 타 환경 검증을 배포 전 체크리스트로 이관.

## 조사 근거

- [ONNX Runtime Node.js binding 공식 문서](https://github.com/microsoft/onnxruntime/blob/main/js/node/README.md) — 사전 빌드 OS별 EP 표, Windows DML/Linux CUDA 지원, macOS CoreML, CUDA 바이너리 사후 설치.
- [ONNX Runtime Execution Providers](https://onnxruntime.ai/docs/execution-providers/) — EP가 별도 가속 라이브러리와 지원 하드웨어에 의존하는 구조.
- [CoreML EP](https://onnxruntime.ai/docs/execution-providers/CoreML-ExecutionProvider.html) — macOS CoreML 포함 빌드와 OS 요구사항.
- [DirectML EP](https://onnxruntime.ai/docs/execution-providers/DirectML-ExecutionProvider.html) — Windows 지원, DX12 요구사항, 배포와 세션 제약.
- [ONNX Runtime v1.31.0 release notes](https://github.com/microsoft/onnxruntime/releases/tag/v1.31.0) — CUDA Plugin EP 0.3.0의 대응 버전과 contributed-op 호환성 주의.
- 로컬 Cargo 소스 `ort-2.0.0-rc.13` — `AutoDevicePolicy::PreferGPU` 정책 설명, `Environment::devices()` 및 `Device::ep()`, profiling 설정과 `Session::end_profiling()` API.
- 저장소 구현: `scripts/build-native.mjs`의 `--ignore-scripts`, `sourceLibrary` 선택 및 `onnxruntime-node@1.31.1` 고정.
