# verify-pr smoke-test 실패 수정

## Goal

- Ubuntu 26.04에서 첫 CLI ball 분석 워커가 SIGILL로 종료된 smoke test의 러너 환경을 복구한다.

## Plan

- [x] 실패한 입력과 네이티브 실행 경로를 확인한다.
- [x] smoke-tests 러너를 Ubuntu 24.04로 고정한다.
- [x] 로컬에서 CLI 분석 smoke test와 워크플로 설정을 검증한다.

## Progress

- 첨부 로그에서 Ubuntu 26.04 러너의 빌드는 성공했고, 첫 ball 분석 워커가 SIGILL로 종료됐다. ONNX Runtime 초기화 중 CPU 재시도를 했다는 로그는 없었다.
- 워크플로 YAML을 파싱해 smoke-tests 러너 고정과 기존 npm test 진입점, frontend 러너 설정을 확인했다.
- macOS arm64의 기존 CLI 산출물에서 `node scripts/verify-cli-analyze.mjs`가 통과했다. ball·pose·bat 추론과 프레임 디렉터리 검증을 포함한다.

## Decisions

- [GitHub Actions의 러너 전환](https://blog.github.com/changelog/2026-09-17-ubuntu-26-generally-available-and-latest-migration/) 이전 환경을 사용하도록 smoke-tests만 Ubuntu 24.04로 고정한다. 분석 테스트의 범위는 유지한다.

## Pending

- 없음.

## Issues

- 첨부 로그만으로 SIGILL을 유발한 함수 또는 명령어는 특정할 수 없다. 실제 GitHub 러너에서의 통과 여부와 Ubuntu 26.04 호환성은 [배포 전 점검 목록](../../../pre-release.md#배포-전-품질성능-확인)에 기록한다.

## Change Log

- 2026-12-06 — 실패 로그를 조사하고 smoke-tests 러너를 고정했다.
