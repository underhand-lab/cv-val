# OS별 공통 네이티브 산출물 배포

## Goal

- 각 OS에서 네이티브 산출물을 한 번 빌드하고 Electron 및 CLI 패키징이 공유하게 한다.

## Plan

- [ ] 기존 배포 workflow의 job 의존성과 취소 가능성을 확인한다.
- [ ] 공유 네이티브 산출물을 이용하는 패키징 경로를 구현한다.
- [ ] 배포 workflow를 OS별 단일 job으로 통합한다.
- [ ] 설정과 셸 구문을 검증하고 남은 플랫폼 검증을 기록한다.

## Progress

- 별도 Electron·CLI job은 동일 OS에서 각자 네이티브 빌드를 실행하고 있다.

## Decisions

- OS별 job 하나에서 build:native를 한 번 수행한 뒤 Electron과 CLI를 패키징한다.
- GitHub Actions의 병렬 행렬에는 macOS arm64와 x64를 명시한다.

## Pending

- workflow 변경 및 검증.

## Issues

- 현재 macOS arm64 환경에서 Windows·macOS CI 취소 동작은 직접 재현할 수 없다.

## Change Log

- 2026-12-07 — 작업 시작

## Progress

- package:electron은 네이티브 런타임 준비 후 Electron 번들과 패키징을 실행한다. build:electron은 준비된 공통 native 산출물을 소비한다.
- build-cli는 공통 native 실행 파일과 런타임이 모두 있으면 이를 복사하고 별도 Rust 빌드를 생략한다.
- release workflow를 OS별 단일 job으로 바꿔 네이티브 빌드, Electron 패키징, CLI 패키징, CLI 실행 및 분석 확인을 한 job 안에서 수행한다.
- macOS x64와 arm64를 별도 행으로 유지해 아키텍처별 산출물이 섞이지 않게 했다.
- workflow YAML 파싱과 release job 의존성 확인을 통과했다.
- macOS arm64에서 Electron 번들, CLI 빌드·패키징 및 패키지 분석 검증을 통과했다.

## Decisions

- 기존 분리 job이 취소된 정확한 원인은 run URL이나 Actions 로그 없이는 확정할 수 없다. 통합으로 한 OS 실행 결과가 앱과 CLI 산출물을 함께 책임진다.
- workflow_dispatch에서도 기존처럼 빌드와 artifact 업로드를 수행하며 릴리스 생성은 건너뛴다.

## Pending

- [배포 전 점검 목록](../../../pre-release.md)에 Windows 및 macOS CI 패키징 결과 확인을 남긴다.

## Issues

- GitHub Actions Windows 및 macOS 러너의 패키징은 로컬에서 재현할 수 없다.

## Change Log

- 2026-12-07 — OS별 공통 native 빌드와 패키징 경로 구현 완료
