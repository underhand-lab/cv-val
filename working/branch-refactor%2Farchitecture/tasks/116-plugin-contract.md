# 플러그인 계약 및 공용 타입 구현

## Goal

- Wasm 플러그인 매니페스트, 입력·출력 ABI, 검증 및 결과 저장 계약을 실제 구현과 일치시킨다.

## Plan

- [x] 현재 CVValData 저장 구조와 1차 결과 직렬화 경계를 확인한다.
- [x] 플러그인 매니페스트 타입 및 package ID, ABI, 파일 메타데이터 검증을 구현한다.
- [x] `requiresLabels`와 `input.targets`를 Rust 결과 `targets` 키 및 schema ID와 연결한다.
- [x] Wasm 입력·출력 JSON 바이트 제한과 object 반환 규칙을 공용 계약으로 고정한다.
- [x] 플러그인 ID 키로 객체를 저장하고 재실행 시 해당 키를 원자적으로 갱신하는 규칙을 정의한다.

## Progress

- 설계 초안은 [Wasm 플러그인 계약](../../../docs/analysis/wasm-plugin-contract.md)에 있다.
- 1차 Rust 결과는 `PipelineResult.targets: BTreeMap<String, TargetSchema>`이며 각 target에 schema ID와 정의가 들어간다. JS `CVValData`는 `analysisTools` 관리자를 통해 `IAnalysisTool` 인스턴스를 보관하고 있어 plugin JSON 객체를 직접 넣는 별도 저장 경계가 아직 없다.
- Wasmtime/Wasmi 의존성이 이미 있으므로 본 단계에서는 의존성을 변경하지 않는다.
- `backend/rust/native/src/plugin_contract.rs`에 manifest 검증, target/schema 호환, 입력/출력 크기 제한, object 결과 검증을 추가했다. 계약 초안의 입력 예시도 `PipelineResult` 실제 직렬화에 맞췄다.
- `PluginManifest`는 schema/ABI, ID/name, target/schema 요구, module 경로, 중복/경로 탈출/해시/총 크기/resource limit를 검사한다.
- Wasmtime 실행기는 import 없는 모듈만 허용하고 memory/fuel 상한, epoch 취소, JSON object 결과 제한을 적용한다.
- CLI 출력 JSON은 `analysisTools` ID-keyed object map을 추가하며 파일 저장은 임시 파일 후 rename으로 원자 갱신한다. CVValData는 object map을 검증 후 교체하며 `.cvval`과 pipeline JSON에서 저장/복원한다.
- `cargo test --manifest-path backend/rust/native/Cargo.toml --test plugin_contract --test plugin_runtime --offline` 통과.

## Decisions

- 별도 분석 type/analysisLabels를 만들지 않고 결과 target ID를 호환 라벨로 사용한다.
- 반환값은 JSON object만 허용한다.

## Pending

- 비주얼라이저는 `CVValData.getPluginResult(id)`를 통해 object를 직접 읽는다. 별도 숫자 배열 IAnalysisTool 어댑터는 만들지 않는다.

## Issues

- 없음.

## Change Log

- 2026-12-03 — 작업 정의.
- 2026-12-03 — 결과 target/schema 경계와 저장 타입의 차이를 조사해 구현 범위를 구체화.
- 2026-12-03 — Rust 공용 플러그인 계약과 target/schema, object 결과 검증 구현.
- 2026-12-03 — 설치/실행/저장 경계를 구현하고 계약·런타임 테스트 통과.
