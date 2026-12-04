# CLI 분석 테스트의 모델 버전 기준 동기화

## Goal

- CLI 분석 결과의 `packageVersion`을 하드코딩된 값 대신 번들 모델 매니페스트와 비교한다.

## Plan

- [x] 1. `yolo11n-ball` 번들 버전과 테스트 기대값이 다른 원인을 확인한다.
- [x] 2. 번들 모델 검증은 매니페스트 버전을 기준으로 비교하고 사용자 설치 모델 검증은 명시 버전을 유지한다.
- [x] 3. macOS 로컬에서 CLI 분석 검증을 실행하고 변경만 커밋한다.

## Progress

- `public/external/models/v3/yolo11n-ball/manifest.json`과 계약 fixture는 `3.1.0`이다. `6f925f52`에서 mapper Wasm과 결과 schema 변경과 함께 `3.0.0`에서 `3.1.0`으로 올라갔다.
- `scripts/verify-cli-analyze.mjs`의 helper 기본 기대값은 `3.0.0`으로 고정되어 있었다. 다른 번들 모델에도 같은 기본값이 적용되므로 매니페스트 기반 비교가 맞다.
- 기본 기대값을 번들 모델의 매니페스트에서 가져오도록 변경했다. 사용자 설치 모델은 테스트에서 생성한 `3.0.1` 기대값을 계속 명시한다.
- macOS에서 `npm run test:cli:analyze`를 실행해 native CLI 재빌드와 ball/pose/bat 분석 검증까지 통과했다.

## Decisions

- 번들 모델의 버전 기대값은 해당 모델의 `manifest.json`에서 가져온다.
- 복사 후 버전을 바꾼 사용자 설치 모델 케이스는 해당 테스트가 만든 명시 버전 `3.0.1`을 계속 비교한다.

## Pending

- 완료.

## Issues

- 없음.

## Change Log

- 2026-12-04 — 버전 기대값 불일치 원인 확인.
- 2026-12-04 — 매니페스트 기반 기대값으로 변경하고 macOS 분석 검증 통과.
