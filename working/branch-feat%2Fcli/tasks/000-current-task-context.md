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
