# GitHub Release에서 iOS 개인 기기 설치 검토

## Goal

- GitHub Release의 iOS 산출물을 Mac에서 받아 개인 iPhone에 설치하는 가능성을 설명한다.

## Plan

- [x] 현재 workflow와 iOS 서명 요구사항을 확인한다.
- [x] 기존 로컬 전용 빌드 명령 제안을 철회한다.
- [x] 앱 다운로드 후 설치에 필요한 서명 및 기기 등록 조건을 기록한다.

## Progress

- GitHub-hosted macOS에서 unsigned archive는 만들 수 있지만, 개인 기기 설치용 IPA에는 개발 팀 서명과 프로비저닝 프로파일이 필요하다.
- 개발 프로파일 방식은 iPhone을 등록하고 사용자 Mac의 개발 서명 자격 증명으로 서명해야 한다. 다른 Mac에서 만든 무서명 archive나 IPA만 내려받는 흐름으로는 설치할 수 없다.
- Apple 개발자 문서는 개발 기기용 IPA export와 등록 기기에서의 설치를 지원하며, ad hoc 배포는 등록된 기기와 개발자 프로그램 설정을 요구한다.
- 이전에 제안했던 로컬 전용 `build:ios:device` 명령과 스크립트를 제거했다.

## Decisions

- GitHub Actions가 개인 서명 정보 없이 설치 가능한 IPA를 제공할 수 있다고 안내하지 않는다.
- 요청은 가능 여부 확인이므로 release workflow에 iOS 배포를 추가하지 않는다.

## Pending

- 없음.

## Issues

- 기기 UDID와 서명 자격 증명이 준비되지 않아 Release IPA 구성은 하지 않았다.

## Change Log

- 2026-12-07 — 설치 조건 확인 및 로컬 빌드 명령 제안 제거
