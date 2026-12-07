# 개발 기기용 iOS Release IPA

## Goal

- 등록된 개인 iPhone에 설치할 iOS IPA를 GitHub Release에 첨부할 수 있는 조건을 정리한다.

## Plan

- [x] Apple 개발 기기용 배포 및 프로비저닝 요구사항을 확인한다.
- [x] 로컬 전용 빌드 명령 제안을 제거한다.
- [x] 현재 저장소와 GitHub Actions 설정의 준비 여부를 기록한다.

## Progress

- GitHub Release에서 받은 IPA를 Mac을 통해 개발 등록된 iPhone에 설치하는 것은 가능하다.
- IPA를 내보내려면 기기가 포함된 development 또는 ad hoc provisioning profile과 이에 맞는 Apple 서명 인증서가 필요하다.
- 이 저장소의 GitHub Actions에는 인증서, provisioning profile, Apple 개발자 자격 증명 Secret이 없다. 프로젝트 파일의 DEVELOPMENT_TEAM 값만으로 서명할 수 없다.
- 임의 사용자의 개발 인증서를 저장소에서 발급하거나 기기 UDID를 추정해 Release 업로드를 구성할 수 없어 현재는 IPA job을 추가하지 않았다.
- 요청에 따라 이전 로컬 전용 `build:ios:device` 명령과 스크립트를 제거했다.

## Decisions

- 사용자가 등록할 본인 기기만 지원하는 목표로 판단한다.
- 사용자의 서명 자격 증명과 기기 프로파일이 준비되기 전에는 GitHub-hosted workflow에서 서명 IPA를 만들 수 없다.

## Pending

- 없음.

## Issues

- GitHub Release IPA 생성을 위해 개발 인증서의 안전한 CI 제공 방법과 해당 iPhone을 포함한 provisioning profile이 필요하다.

## Change Log

- 2026-12-07 — 개발 기기용 IPA 조건 확인
