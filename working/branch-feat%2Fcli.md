# Current Task

## Goal

* `deploy.yml`에서 Windows/macOS CLI 빌드 artifact를 자동 생성하도록 구성한다.

## Plan

* [x] 현재 `working.md`와 배포 워크플로, CLI 빌드 스크립트를 확인한다.
* [x] CLI 빌드 산출물 구조와 릴리스 포함 방식을 결정한다.
* [x] `.github/workflows/deploy.yml`에 OS별 CLI 빌드 및 artifact 업로드를 추가한다.
* [x] 릴리스 생성 단계에 CLI artifact를 포함한다.
* [x] 워크플로 변경 검증을 수행하고 `working.md`를 갱신한다.

## Progress

* `package.json`에 `build:cli`와 `bin.cv-val`이 이미 정의되어 있음을 확인했다.
* `scripts/build-cli.mjs`는 `out/cli/index.js` 단일 Node ESM 번들을 생성하고 실행 권한을 부여한다.
* 현재 `deploy.yml`은 web, Electron desktop, release 생성만 수행하며 CLI artifact 업로드는 없다.
* `build-cli` matrix job을 추가해 Windows/macOS에서 CLI를 빌드하고 OS별 launcher와 함께 artifact로 업로드하도록 수정했다.
* release 생성 단계가 Electron artifact와 CLI artifact를 함께 포함하도록 수정했다.
* `npm run build:cli`, `git diff --check`, YAML parse 검증이 통과했다.

## Decisions

* CLI 실행 파일은 별도 바이너리 패키징 도구를 추가하지 않고 기존 `npm run build:cli` 산출물을 OS별 artifact로 업로드한다.
* 사용자 요청 없이 새 의존성이나 packaging 도구를 추가하지 않는다.

## Pending

* None.

## Issues

* None.

## Change Log

* 2026-07-28: Started CLI artifact workflow update.
* 2026-07-28: Completed CLI artifact workflow update.

## feat/cli 통합 PR · 2026-11-29

### Plan

- [x] 작업 내용을 보존한 뒤 feat/cli로 이동한다.
- [x] CLI 구조에 맞춰 코드 및 문서 충돌을 해결한다.
- [x] 통합 빌드와 데이터·CLI 스모크 테스트를 확인한다.
- [x] 검증 결과와 브랜치 변경을 커밋·PR에 포함할 준비를 마친다.

### Progress

- 작업 트리를 stash에 보존하고 feat/cli로 옮겼다.
- 충돌 5건을 해결했다. GUI 경로에 모델 주소와 공용 버튼을 반영하고, CLI TODO와 개선 TODO를 함께 보존했다. 기존 루트 작업 기록을 브랜치별 파일로 보존했다.

### Verification

- 원격 모델 주소를 지정한 웹 빌드와 CLI 빌드가 통과했다.
- 데이터 스모크와 CLI 스모크 4개가 통과했다. 문서 링크와 diff 공백도 확인했다.
- PR 워크플로에서 다섯 가지 스모크 테스트를 항상 실행하도록 설정했다.

### Pending

- GitHub PR에서 원격 검증 결과를 확인한다. 배포 환경의 원격 웹 모델 및 Electron 오프라인 초기화와 플랫폼별 테마·버튼 런타임 검증은 TODO에 남겼다.

### Change Log

- 2026-11-29 — feat/cli에 UI, 모델 배포, 문서 변경을 통합하고 로컬 검증을 마쳤다.
