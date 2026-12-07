# Windows FFmpeg native 빌드 옵션 수정

## Goal

- Windows MSVC가 거부하는 FFmpeg CPU 옵션을 생략하고 변경을 커밋한다.
- 요청한 v0.1.0-alpha 로컬·원격 태그를 제거한다.

## Plan

- [x] Windows 네이티브 빌드 단계에 CPU 옵션 환경값 적용
- [x] 변경 범위 정적 검토
- [x] 코드와 작업 기록을 분리해 커밋
- [x] 로컬 및 원격 태그 제거 확인

## Progress

- Windows 네이티브 빌드 단계에 두 환경값을 빈 문자열로 설정했다.

## Decisions

- 요청에 따라 원격 태그도 삭제한다.

## Pending

- Windows Actions에서 실제 빌드 성공 여부는 원격 워크플로 실행 전까지 확인할 수 없다.

## Issues

- `temp.md`에 기존 사용자 변경이 있어 건드리지 않는다.

## Change Log

- 2026-12-07 — 작업 시작 및 워크플로 수정
- 2026-12-07 — 기존 커밋 확인 및 로컬·원격 `v0.1.0-alpha` 태그 삭제 검증
