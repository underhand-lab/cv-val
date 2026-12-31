# CLI에서 분석 결과(.pipeline.json) 읽기

## Goal

- `inspect`, `validate`, `export`가 `analyze` 결과를 읽는다.

## Plan

- [x] 1단계: 프레임 검증 로직 분리와 pipeline 결과 읽기 구현
- [x] 2단계: CLI 계약 검증 추가와 실행
- [x] 3단계: CLI 문서 갱신

## Progress

- 구현 완료. `test:cli`, `test:cli:analyze` 통과.
- `test-fixtures.local/pitcher.MP4`의 공·자세 분석 결과(20프레임)로 `validate`, `csv` 내보내기 확인.

## Decisions

- `.json` 입력은 pipeline 결과로 처리한다.
- `validate`는 파일에 담긴 스키마 정의로 검증한다. 모델 패키지와의 해시 대조는 하지 않는다.
- 입력을 덮어쓰지 않도록 JSON 내보내기 기본 경로는 `<이름>.pipeline.export.json`이다.

## Pending

-

## Issues

- `scripts/build-native-cli.mjs`는 `out/native/cvval-cli`가 있으면 다시 컴파일하지 않는다. Rust 수정 후 `build:cli`만 실행하면 이전 바이너리가 쓰인다. `node scripts/build-native.mjs`를 먼저 실행해 우회했다. 수정하지 않음.

## Change Log

- 2026-12-31 — 작업 시작
