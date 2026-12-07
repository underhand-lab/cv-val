# CI Runner 및 CPU 진단 로그 추가

## Goal

- PR 검증에서 일시적인 `SIGILL` 등 네이티브 실행 오류가 발생했을 때 Runner CPU 기능과 Rust 캐시 사용 여부를 사후 비교할 수 있게 진단 정보를 기록한다.

## Plan

- [x] 1단계: PR 워크플로에 OS/아키텍처, CPU 모델·플래그, Rust compiler 및 target 정보를 출력하는 읽기 전용 진단 단계를 추가한다.
- [x] 2단계: `rust-cache`가 제공하는 정확한 캐시 적중 여부를 별도 로그로 출력한다.
- [x] 3단계: 변경된 워크플로의 YAML 구조와 진단 명령을 로컬에서 점검하고 `git diff --check`를 확인한다.

## Progress

- PR 검증 워크플로에 Runner 환경 진단 및 Rust 캐시 적중 여부 출력 단계를 추가했다.
- 로컬 YAML 파싱 및 `git diff --check`를 통과했다.
- 참고 근거: [PR 테스트 SIGILL 원인 진단](../../branch-main/tasks/012-pr-test-sigill-diagnosis.md). 실패 실행은 Ubuntu 24.04.5 x64였고 분석 워커가 `SIGILL`로 종료했으며, 성공한 리런과 실제 CPU 플래그 및 cache hit/miss를 비교하지 못했다.

## Decisions

- 로그에는 OS/아키텍처, CPU 모델 및 CPU feature flags, `rustc -Vv` target 정보를 포함한다.
- CPU 플래그와 compiler target을 구분해 실제 Runner CPU 능력과 빌드 대상 정보를 각각 확인한다.
- `rustc -Vv`와 `rustup show active-toolchain`으로 compiler host/target/toolchain을 기록한다.
- `lscpu`로 Runner architecture, CPU model, instruction flags를 기록한다.
- rust-cache 문서의 공개 output은 exact `cache-hit` boolean이다. 복원된 key 자체를 제공하는 output은 없어 키 원문 대신 exact hit true/false를 별도 로그에 남긴다.
- 캐시를 비활성화하거나 캐시 키 정책을 바꾸지 않는다.

## Pending

- 커밋 대기.

## Issues

- rust-cache의 공개 output으로는 restore key 원문을 얻을 수 없어 별도 출력하지 않는다.

## Change Log

- 2026-12-07 — CI Runner 및 CPU 진단 로그 추가 계획 작성
- 2026-12-07 — PR 워크플로에 Runner/CPU/Rust 및 정확한 cache-hit 로그 추가
