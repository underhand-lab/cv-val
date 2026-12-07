# Windows FFmpeg 헤더 설치 실패 분석

## Goal

- Windows 배포 빌드 중단 원인을 확인한다.

## Plan

- [x] 첨부 로그에서 실패 단계 확인
- [x] GitHub Actions 원본 로그와 로컬 빌드 설정 대조
- [x] 최초 실패와 확인 한계 기록

## Progress

- `Build shared native runtime`에서 FFmpeg 9.1의 `make install`이 실패했다. Bash가 닫는 큰따옴표를 찾지 못해 `install-libavutil-headers` 타깃이 종료 코드 2로 중단됐고, `ffmpeg-sys-next 9.1.1` 빌드 스크립트가 패닉을 일으켰다.
- 첨부 로그에 보이는 `stdbit.h` 오류는 configure의 기능 검사다. 원본 로그는 이후 컴파일과 설치 단계 진입을 보여준다.

## Decisions

- 원인 분석 범위에서 작업 기록을 갱신했다.

## Pending

- 실패한 설치 레시피의 확장 명령이 원본 로그에 없어 따옴표가 깨지는 정확한 입력은 확인하지 못했다.

## Issues

- 없음

## Change Log

- 2026-12-07 — 실행 47762682437 원본 로그 분석 완료
