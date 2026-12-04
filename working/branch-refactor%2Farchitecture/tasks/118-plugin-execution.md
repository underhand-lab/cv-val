# 1차 분석 후 플러그인 실행 및 결과 저장

## Goal

- 1차 분석 결과가 확정된 뒤 호환 플러그인을 실행하고 객체 결과를 ID 키로 저장한다.

## Plan

- [x] Rust 실행기에서 검증된 Wasm 모듈 초기화·호출·정리를 연결한다.
- [x] 1차 결과의 target과 schema 정보를 입력으로 구성한다.
- [x] 기본·허용·제외 목록을 해석하고 plugin ID 정렬 순서를 적용한다.
- [x] 플러그인별 결과 객체를 분석 데이터 딕셔너리에 ID 키로 저장한다.
- [x] 실패·취소 시 부분 결과를 저장하지 않고 1차 결과를 유지한다.
- [x] CLI JSON/파일 출력과 CVValData 저장 경로를 같은 `analysisTools` map으로 연결한다.

## Progress

- 입력·출력 예시는 [Wasm 플러그인 계약](../../../docs/analysis/wasm-plugin-contract.md)에 있다.
- `plugin_runtime.rs`는 제한된 `memory`, allocator/run export, 선택 `cvval_plugin_init`만 허용하고 import를 거부한다. 반환 packed i64의 상위 32비트는 output pointer, 하위 32비트는 byte length다.
- service/CLI 실행은 정렬된 ID 순서이며 실패 플러그인만 `pluginErrors`에 남기고 1차 결과와 다른 플러그인 성공 결과를 유지한다. 결과는 플러그인별 완성 object만 교체한다.
- Native runtime 테스트에서 JSON object output 및 plugin lease 수명 동작을 확인했다.

## Decisions

- 플러그인은 다른 플러그인의 결과를 입력으로 받지 않는다.
- 플러그인 실패는 해당 플러그인의 출력만 실패시키며 1차 분석 결과는 보존한다.

## Pending

- `limits`는 memory/fuel 기반이며 독립 wall-clock 한도는 두지 않는다. fuel 상한과 취소 시 epoch interrupt가 실행을 제한한다.

## Issues

- 없음.

## Change Log

- 2026-12-03 — 작업 정의.
- 2026-12-03 — Wasmtime ABI, 결과 처리 및 실행 순서 구현.
