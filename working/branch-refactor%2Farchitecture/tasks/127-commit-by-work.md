# 작업 내용별 커밋 분리

## Goal

- 미커밋 변경을 기능 및 작업 단위별로 검토 가능한 커밋으로 정리한다.

## Plan

- [x] 1. 변경 파일과 기존 작업 기록을 확인해 커밋 그룹을 정한다.
- [x] 2. 각 그룹을 독립적으로 스테이징하고 diff를 검토한다.
- [x] 3. 그룹별 커밋을 만들고 잔여 변경을 확인한다.
- [x] 4. 브랜치 작업 색인과 현재 작업 상태를 갱신한다.

## Progress

- Wasm 플러그인·분석 시계열화 및 연관 코어 변경을 기능 커밋으로 기록했다.
- FFmpeg 의존성 준비와 배포 workflow 변경을 별도 빌드 커밋으로 기록했다.
- 작업 지침과 경로 해석기 변경을 문서 커밋으로 기록했다.

## Decisions

- 기존 Pose Heavy 제외, Wasm trap 진단, GPU 초기화 fallback 커밋은 재작성하지 않는다.
- target 디렉터리와 `temp.md`는 커밋에서 제외한다.

## Pending

- 플러그인 기반(작업 115–120): `c782a904 feat: add wasm plugin management and execution`
- 분석 계산기 Wasm 이전(작업 123): `6f925f52 feat: migrate analysis series tools to wasm`
- FFmpeg 빌드 준비(작업 121–122): `1767495c build: prepare ffmpeg dependencies for packaging`
- 작업 문서/경로 규칙: 완료 기록과 함께 별도 문서 커밋

## Issues

-

## Change Log

- 2026-12-03 — 작업 시작.
- 2026-12-03 — 이전 기능 커밋을 작업 문서의 115–120, 123 단계에 맞춰 분리하고 FFmpeg 변경을 121–122 작업으로 묶음.
