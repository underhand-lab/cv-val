# FFmpeg 빌드 로그 출력

## Goal

- Windows Actions에서 네이티브 빌드가 실패하면 FFmpeg configure 로그를 Actions 출력에 노출한다.

## Plan

- [x] 실패 정리 단계에 configure 로그 탐색 및 출력 추가
- [x] 워크플로 문법과 diff 확인
- [x] 작업 기록 및 색인 갱신

## Progress

- Windows 네이티브 빌드가 실패하면 후속 단계에서 워크스페이스의 `config.log`를 재귀 탐색하고, 경로에 `ffmpeg` 또는 `ffbuild`가 포함된 로그를 Actions 출력에 기록한다. 찾지 못하면 그 사실을 명시한다.

## Decisions

- 빌드 실패 여부와 무관하게 실행되는 사후 단계에서 `config.log`를 찾아 출력한다.

## Pending

- 없음.

## Issues

- 없음.

## Change Log

- 2026-12-07 — 구현 및 확인 완료
