# PR 테스트 SIGILL 원인 진단

## Goal

- 첨부된 PR 테스트 실패 로그에서 실패 단계와 가능한 원인을 특정한다.

## Plan

- [x] 현재 브랜치와 기존 작업 기록 확인
- [x] 로그의 실패 지점과 네이티브 빌드 경로 확인
- [x] PR 워크플로의 Runner 설정 및 관련 이력 대조
- [x] 진단 결과와 확인 한계를 작업 기록에 남김

## Progress

- `test:data`는 통과했고 `test:cli:analyze`에서 빌드된 Linux CLI를 실행할 때 종료했다.
- `scripts/verify-cli-analyze.mjs`의 CLI 실행은 상태 코드 1 전에 워커가 `signal: 4 (SIGILL)`로 종료됐다고 보고한다.
- `scripts/build-native-cli.mjs`가 Rust release 바이너리를 빌드하고, `scripts/build-native.mjs`가 그 바이너리와 동적 ONNX Runtime을 묶는다. 이 로그의 실패는 JS 테스트 단언 자체보다 실행 중 CPU 비호환 명령을 만난 네이티브 프로세스 오류에 부합한다.
- 현재 `.github/workflows/verify-pr.yml`은 `ubuntu-24.04`를 지정한다. 해당 줄의 이력은 Ubuntu 26.04에서 동일한 SIGILL 문제가 발생해 2026-12-06에 Runner를 고정한 변경이다.
- 첨부 로그는 실행 당시 Runner 이미지/OS, 커밋 SHA, 캐시 키와 캐시 복원 여부를 포함하지 않아 이 실행이 Runner 수정 전인지 또는 복원된 캐시 바이너리가 원인인지 결정적으로 가를 수 없다.

### 첨부된 Actions HTML 후속 확인

- Actions HTML의 실행 제목은 `docs: 디자인 관련 문서 정리 · underhand-lab/cv-val@e5f5116`이며 체크아웃 커밋은 `e5f51167eacd5ca8a86b25aa1248280660ad64a7`이다.
- 해당 커밋의 워크플로 파일도 `runs-on: ubuntu-24.04`를 명시한다. 실제 job 메타데이터는 Ubuntu 24.04.5, 이미지 `ubuntu-24.04` 버전 `20261129.29.1`이다.
- 단계 목록에는 `Run Swatinem/rust-cache@v2` (5번, 성공, 8초)가 `npm ci`와 `Test`보다 먼저 존재한다. 사용자가 복사한 상단만 보면 단계 실행 본문이 표시되지 않아 보이지 않을 수 있다.
- 첨부 HTML에는 rust-cache 단계의 본문 로그가 포함되지 않아 cache hit/miss, restored key는 판별할 수 없다. `Test`는 14:37:10 KST에 시작해 14:38:04에 실패했다.
- 따라서 Ubuntu 26.04 가설은 이번 실행에서는 배제된다. cache가 적중했는지 알 수 없으므로 캐시 원인 여부도 아직 결론낼 수 없다.
- `f6ead25` 이후 테스트 실행 코드와 실행 파이프라인 변경이 다수 있으므로(사용자가 제공한 커밋 통과 사실만으로) 원인을 바로 특정할 수 없다. 현재 로그만으로 확보된 정확한 실패는 Linux native CLI 분석 worker의 SIGILL이다.

## Decisions

- 현재 증거에 따른 원인은 분석 워커의 Linux 네이티브 실행 파일에서 발생한 `SIGILL`이며, 가장 유력한 조건은 Runner CPU가 제공하지 않는 명령을 해당 바이너리(또는 ONNX Runtime)가 사용한 것이다.
- 현재 워크플로의 Ubuntu 24.04 고정이 이미 과거 동일 증상에 대한 조치이므로, 진단 요청 범위에서 추가 코드는 수정하지 않는다.

## Pending

- cache hit/miss를 확정하려면 첨부 HTML에 빠진 `Run Swatinem/rust-cache@v2` 단계 로그 본문이 필요하다. 현재까지는 실행 링크 및 첨부 자료가 포함한 범위 내에서만 판별했다.

## Issues

- 로그는 Runner 메타데이터와 Rust cache 상태를 생략하고 있다.
- 작업 전부터 존재한 `temp.md`의 수정은 사용자 변경으로 보고 손대지 않았다.

## Change Log

- 2026-12-07 — 첨부 로그와 워크플로 이력을 대조해 SIGILL 원인 진단
- 2026-12-07 — Actions HTML에서 실행 커밋, Runner 이미지, 단계 목록 확인
