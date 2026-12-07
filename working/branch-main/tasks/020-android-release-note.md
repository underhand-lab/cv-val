# Android 지원 릴리스 노트 반영

## Goal

- Android 빌드 및 APK 제공 지원을 최신 릴리스 노트에 기록한다.

## Plan

- [x] 현재 릴리스 노트와 Android workflow 동작을 확인한다.
- [x] Android 빌드와 APK 제공 내용을 반영한다.
- [x] 문서 변경을 검증하고 작업 기록을 완료한다.

## Progress

- Android debug APK는 GitHub Actions artifact로 업로드되며 태그 release에 포함된다.
- 설치 및 실행 항목에 Release APK 내려받기, 출처 불명 앱 권한 허용, 설치 과정을 추가했다.
- 릴리스 노트의 설치 및 실행 항목에 Android 설치 절차와 디버그 빌드 서명 상태를 안내했다.

## Decisions

- 앱 배포 서명 없이 생성되는 debug APK임을 사용자에게 알린다.

## Pending

- 없음.

## Issues

- 없음.

## Change Log

- 2026-12-07 — Android APK 안내 추가
