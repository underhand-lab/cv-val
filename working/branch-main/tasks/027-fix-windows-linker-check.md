# Windows 링커 경로 검사 수정

## Goal

- Actions에서 복수의 `link.exe` 경로가 반환되어 MSVC 사전 검사가 오탐 실패하는 문제를 수정한다.

## Plan

- [x] MSVC 링커 후보를 경로별로 검사한다.
- [x] 빌드 환경에서 Git Unix 도구 경로의 우선순위를 조정한다.
- [x] 워크플로 구문을 확인하고 기록한다.

## Progress

- PowerShell에서 `Get-Command`가 반환하는 각 링커 후보를 배열로 검사해 컴파일러와 같은 디렉터리의 MSVC 링커가 있는지 확인하도록 수정했다.
- FFmpeg 빌드 환경 PATH에서 `C:\Program Files\Git\usr\bin`을 제거해 GNU `link.exe`가 앞에 배치될 가능성을 막았다.

## Decisions

- 컴파일러와 동일 디렉터리의 `link.exe`가 후보에 존재하는지 확인한다.

## Pending

- 없음.

## Issues

- 없음.

## Change Log

- 2026-12-07 — 수정 및 정적 검증 완료
