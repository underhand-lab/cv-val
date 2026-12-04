# Rust CLI GPU 실패 후 CPU 전환 복구 계획

## Goal

- 기본 CLI 분석에서 가속 장치를 사용할 수 없거나 초기화가 실패하면 CPU로 분석을 완료한다.

## Plan

- [x] ORT 로드, 환경 생성과 빌더 초기화, 정책 설정, 세션 생성의 진단 지점을 기록한다.
- [x] GPU 초기화에서 반환된 오류를 CPU 재시도에 연결하고, 네이티브 종료는 자식 프로세스로 격리한다.
- [x] CPU 경로에서 CPUExecutionProvider를 명시하고 로컬에서 ORT 초기화와 추론을 확인한다.
- [x] 로컬에서 대표 ball 분석과 GPU 초기화 실패를 모사한 기본 경로를 검증한다. CPU에서 분석 결과가 생성되는지 확인한다.

## Progress

- PR 로그에서 빌드와 데이터 검증은 성공했다. 최초 실패는 검증 스크립트 47행의 ball 분석이다. 네이티브 ORT WebGPU 초기화가 Vulkan 어댑터를 얻지 못해 C++ terminate로 끝났다.
- onnx.rs의 CPU 재시도는 GPU 세션 생성이 Err를 반환할 때만 실행된다. Environment::current(), Session::builder(), with_auto_device()의 Err도 현재는 ?로 조기 반환한다. 네이티브 종료는 어느 Err 분기로도 전달되지 않는다.
- 로그에 네이티브 호출 스택이 없어 WebGPU 초기화의 정확한 호출 경계는 미확정이다. 이전 기록에서 PreferGPU를 직접 호출 지점으로 단정한 부분을 정정한다.
- ort 2.0.0-rc.13의 세션 빌더는 기본 자동 장치 정책도 설정한다. PreferGPU 한 줄을 삭제하는 것만으로 CPU 전용 동작을 보장할 수 없다.

## Decisions

- 기본 CLI의 자동 CPU 전환을 수정 대상으로 삼는다. PR에서만 CPU를 강제하면 이 회귀를 가릴 수 있다.
- 자식 프로세스가 필요하면 부모가 초기화 완료 전 비정상 종료를 감지해 CPU로 한 번만 재시도한다. 취소나 잘못된 입력은 재시도 대상으로 취급하지 않는다. 별도 사전 탐색만으로 실제 GPU 초기화의 안전을 보장할 수 없다.
- CPU 경로의 ORT 환경 생성 자체가 종료 지점이면 세션 옵션으로 피할 수 없다. 이 경우 GPU 초기화를 하지 않는 런타임 구성을 별도로 검토한다.

## Implementation and verification

- analyze의 상위 프로세스가 ORT 초기화 중 비정상 종료를 감지하면 CPU 장치만 지정한 새 프로세스로 한 번 재시도한다. 정상적으로 반환되는 GPU 초기화 오류는 같은 프로세스에서 CPU로 전환한다.
- macOS에서 npm run test:cli:analyze를 통과했다. 별도 임시 하네스에서 GPU 세션 생성 중 SIGABRT를 모사하고, 실제 Rust CLI CPU 프로세스가 ball 프레임을 출력하는 것을 확인했다.
- CPU 경로도 동일 ORT 환경을 생성한다. Linux에서 환경 생성 자체가 WebGPU 초기화로 종료되면 별도의 런타임 구성이 필요할 수 있다. 실제 호출 지점은 Linux PR에서 확인해야 한다.

## Pending

- 로컬 구현과 대표 검증 완료. 환경별 확인은 [배포 전 점검 목록](../../../pre-release.md)에 기록했다.

## Issues

- 현재 macOS에서는 Ubuntu runner의 동일한 Linux x64 ORT/Vulkan 조합을 재현하지 못한다. 로컬의 실패 모사는 실제 Linux 실패 재현을 대신하지 않는다.

## Change Log

- 2026-12-04 — 전체 로그와 CPU 재시도 범위를 대조하고 제품 CLI의 복구 계획을 작성했다.

- 2026-12-04 — Rust CLI CPU 재시도 구현 및 macOS 분석 검증 완료.
