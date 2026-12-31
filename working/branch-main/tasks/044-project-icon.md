# 프로젝트 아이콘 교체

## Goal

- `icons/cv-val.png`를 웹, Electron, 모바일 앱 아이콘의 공통 원본으로 사용한다.

## Plan

- [x] 플랫폼별 아이콘 경로와 생성 도구를 확인한다.
- [x] 공통 원본을 연결하고 네이티브 아이콘을 갱신한다.
- [x] 로컬 빌드와 산출물을 검증한다.

## Progress

- 웹 파비콘과 매니페스트, Electron 창과 패키지가 공통 PNG를 사용한다.
- Android 및 iOS 런처 아이콘은 `npm run icons:mobile`로 생성한다. 모바일 빌드에서 생성 명령을 먼저 실행한다.
- 웹 원격 모델 모드, Electron 번들, 모바일 빌드 및 TypeScript 검사가 통과했다. 웹·모바일·Electron 산출물의 PNG가 공통 원본과 일치하고, Electron 패키저가 ICNS와 ICO를 생성하는 것을 확인했다.

## Decisions

- 공통 원본은 1024×1024 PNG를 사용한다. iOS 앱 아이콘에는 흰 배경을 적용한다.
- Android는 기존 밀도별 런처 리소스와 어댑티브 아이콘 배경을 사용한다.

## Pending

- 설치된 앱의 아이콘 표시는 [배포 전 점검 목록](../../../pre-release.md#3단계)에 기록했다.

## Issues

- Windows 및 모바일 실기기에서 설치 후 아이콘 표시는 현재 로컬 빌드에서 확인할 수 없다.

## Change Log

- 2026-12-31 — 공통 원본 연결, 모바일 아이콘 생성 및 로컬 검증 완료.
