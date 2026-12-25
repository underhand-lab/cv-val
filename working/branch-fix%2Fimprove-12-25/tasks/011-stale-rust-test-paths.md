# Rust 테스트의 옛 경로 수정

## Goal

- 이전 폴더 구조의 경로를 참조해 실패하는 Rust 테스트를 고친다. 앱 코드와 검사 내용은 바꾸지 않는다.

## Plan

- [x] 실패 원인 확인
- [x] 경로 수정
- [x] ONNX Runtime을 지정해 실제 추론까지 확인
- [x] 나머지 미실행 테스트 확인

## Progress

- `binary_stage`, `onnx`, `manifest`와 원인이 같은 `assets`, `stages`, `jit_benchmark`의 `public`·`contracts` 상대 경로를 현재 구조에 맞췄다.
- macOS arm64에서 `CV_VAL_TEST_ORT_DYLIB`와 `CV_VAL_BENCH_PREPROCESS=1`을 지정해 6개가 모두 통과했다. `package`, `plugin_contract`, `plugin_runtime`, `preprocess`, `schema`도 통과했다.

## Decisions

- 같은 원인으로 깨진 세 파일은 경로 문자열만 바꾸면 되므로 함께 고쳤다.

## Pending

- 없음

## Issues

- `onnx` 등 일부 테스트는 `CV_VAL_TEST_ORT_DYLIB`가 없으면 검사 없이 통과로 표시된다. 경로 오류가 드러나지 않을 수 있으나 동작은 바꾸지 않았다.
- `plugin_runtime`의 `executes_each_built_analysis_plugin_in_wasmtime`은 별도 스크립트용으로 제외(ignored)되어 있어 실행하지 않았다.
