# macOS·Windows·Android 배포 빌드 매트릭스 통합

## Goal

- 세 플랫폼 빌드를 하나의 `build-matrix`로 실행하고 플랫폼별 산출물과 릴리스 연결을 유지한다.

## Plan

- [x] 기존 빌드와 릴리스 의존 관계 확인
- [x] 빌드 매트릭스와 플랫폼별 단계 구성
- [x] YAML 및 플랫폼별 단계와 산출물 연결 정적 검증

## Progress

- 기존 Windows 매트릭스에 항목 하나만 있었고 macOS와 Android는 독립 job이었다. 세 job 사이에 순서를 강제하는 `needs`는 없었다.
- 단일 `build-matrix`에 Windows, macOS arm64, Android를 구성하고 `fail-fast: false`를 적용했다.
- 매트릭스별 빌드 단계, 업로드 이름의 고유성, 릴리스의 매트릭스 의존성과 다운로드 패턴을 YAML 파싱 후 검증했다. `git diff --check`도 통과했다.

## Decisions

- macOS arm64, Windows, Android를 매트릭스 항목으로 둔다. 기존 웹 job과 릴리스 실행 조건을 유지한다. 릴리스는 플랫폼 산출물만 다운로드한다.

## Pending

- 로컬에서 GitHub Actions 러너 빌드와 릴리스 첨부를 실행할 수 없어 [배포 전 점검 목록](../../../pre-release.md)에 남겼다.

## Issues

- 없음

## Change Log

- 2026-12-07 — 구현 및 정적 검증 완료
