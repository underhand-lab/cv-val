# Wasm 2차 분석 플러그인 구현 로드맵

## Goal

- 플러그인 설치·실행·결과 저장·서비스 연동을 계약에 따라 단계별로 구현할 수 있게 작업을 나눈다.
- 플러그인 결과는 플러그인 ID를 키로 한 JSON object로 CVValData의 분석 데이터 딕셔너리에 저장한다.

## Plan

- [x] [플러그인 계약 및 공용 타입 구현](116-plugin-contract.md)
- [x] [Rust CLI 플러그인 명령 구현](117-plugin-cli.md)
- [x] [1차 분석 후 플러그인 실행 및 결과 저장](118-plugin-execution.md)
- [x] [service 플러그인 관리와 활성 데이터 재분석](119-plugin-service.md)
- [x] [GUI 플러그인 결과 연결 및 최종 통합](120-plugin-gui.md)

## Decisions

- v3 패키지 `targets` 키가 결과 라벨과 분석 대상이다. 별도 analysis type/label 필드는 추가하지 않는다.
- 플러그인은 Wasm으로 실행하고, 입력은 1차 분석 결과와 제한된 옵션으로 한정한다.
- 결과 최상위 값은 JSON object여야 하며 저장 키는 플러그인 ID다.
- 비주얼라이저는 CVValData에서 해당 키의 객체를 읽는다. 플러그인 실행 모듈은 UI를 포함하지 않는다.
- 기본 실행은 target·입력 스키마 호환 플러그인이다. CLI의 반복 가능한 `--plugin`은 실행 목록을 제한하고 `--exclude-plugin`은 기본 목록에서 제외한다. 두 옵션은 함께 쓸 수 없다.
- service는 분석 세션 ID를 결과에 포함한다. 설치 후 활성 세션과 일치하는 1차 결과가 있으면 바로 실행하고, GUI는 세션 ID와 분석 버전을 확인한 뒤 결과를 적용한다.

## Dependencies and order

- 116은 공개 입력·출력 계약, 검증 규칙, CVValData 저장 형태를 확정하며 다른 구현의 선행 조건이다.
- 117과 118은 공용 계약 위에서 진행한다. CLI 경로로 우선 플러그인 설치 및 독립 분석을 확인한다.
- 119는 설치 저장소, 실행기, CVValData 세션 소유권 및 결과 IPC가 연결되어야 한다.
- 120은 저장된 객체를 읽는 비주얼라이저 호환 경계와 설치·실행 상태 표시를 연결한다.

## Progress

- 현재 계약 초안: [Wasm 플러그인 계약](../../../docs/analysis/wasm-plugin-contract.md)
- 구현 전 코드 확인 결과 기존 GUI 플러그인 로더는 JavaScript 모듈 방식이며, Rust CLI/service에는 새 플러그인 명령과 Wasm 실행 흐름이 필요하다.
- Rust CLI는 독립 `analyze` 및 `models` 명령이며, `PipelineResult.targets`는 target ID에서 schema metadata로 연결된다. Wasmtime과 Wasmi는 이미 의존성에 포함되어 있다.
- service는 활성 파이프라인 결과 snapshot을 보유하고, sessionId 일치 여부로 오래된 결과가 다른 영상에 적용되지 않게 한다.

## Execution Plan

- [x] Rust 공용 계약과 플러그인 패키지 설치·실행 경계를 완성한다.
- [x] CLI 플러그인 관리/선택 옵션을 추가하고 독립 실행을 연결한다.
- [x] 1차 분석 결과의 JSON object 플러그인 결과를 원자 저장한다.
- [x] service 설치·제거 및 활성 데이터 재분석 IPC를 연결한다.
- [x] GUI에서 Wasm 플러그인 관리와 JSON 결과를 CVValData 및 시각화 경계에 연결한다.
- [x] 최소 범위 검증으로 통합 경로의 1단계 오류가 없는지 확인한다.

## Progress

- CLI, service, GUI 경로를 116–120 단계 문서와 같이 구현했다. Wasm 실행은 import를 허용하지 않고 memory/fuel 제한과 취소 interrupt를 적용한다.
- 검증: native CLI `cargo check` 통과, plugin contract/runtime 테스트 3건 통과, `npm run build:web` 통과, `git diff --check` 통과.
- 전체 TypeScript `tsc --noEmit`에는 변경 파일 바깥의 기존 legacy 페이지/alias 및 WebGL 관련 오류가 남아 있다. 변경 파일에 대한 오류는 확인되지 않았다.

## Pending

- 없음.

## Issues

- 전체 `tsc --noEmit`은 변경 범위 밖의 기존 legacy 페이지/alias 및 WebGL 호스트 오류로 실패한다.
- `cargo fmt --check`는 기존 Rust 코드와 이번 compact 스타일 Rust 파일들의 포맷 차이로 실패했다. 전역 자동 포맷은 관련 없는 Rust 파일까지 대량 변경하므로 적용하지 않았다.

## Change Log

- 2026-12-03 — 사용자 요청에 따라 플러그인 구현 작업 분해 및 순서 정의.
- 2026-12-03 — 실제 Rust 결과/CLI 경계를 확인하고 116 계약 단계 구현을 시작.
- 2026-12-03 — Rust 공용 plugin 계약 타입/검증과 ABI 문서를 실제 결과 형식으로 갱신.
- 2026-12-03 — 사용자 요청에 따라 로드맵 하위 단계의 실제 CLI/service/GUI 구현을 계속한다.
- 2026-12-03 — CLI, service, GUI 구현과 제한 범위 검증을 완료하고 하위 작업 상태를 반영.
