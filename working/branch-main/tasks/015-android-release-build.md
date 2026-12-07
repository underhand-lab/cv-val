# Android 배포 빌드 추가

## Goal

- 기존 OS별 배포 workflow에 Android APK 빌드를 추가한다.

## Plan

- [x] Capacitor Android 프로젝트와 Gradle 빌드 변형을 확인한다.
- [x] 별도 Android job에서 모바일 번들 동기화와 APK 빌드를 수행한다.
- [x] APK를 workflow artifact 및 태그 release에 포함한다.
- [x] YAML을 검증하고 실행할 수 없는 검증을 기록한다.

## Progress

- Capacitor Android 프로젝트가 존재하고 Release 빌드에 서명 설정은 없다.

## Decisions

- 공개 다운로드 가능한 서명 앱 제공은 요청 범위 밖이므로 CI에서 설치 가능한 debug APK를 만든다.

## Pending

- GitHub Actions에서 APK 빌드 및 릴리스 첨부를 확인한다.

## Issues

- 현재 로컬에는 Android SDK가 없어 Gradle APK 빌드를 실행할 수 없다. 디버그 APK는 테스트용 서명 산출물이며 공개 배포용 Android 서명 APK/AAB는 아니다.

## Change Log

- 2026-12-07 — Android debug APK job 및 릴리스 artifact 연결
