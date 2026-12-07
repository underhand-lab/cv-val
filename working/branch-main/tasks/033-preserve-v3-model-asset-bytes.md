# v3 모델 자산 줄바꿈 변환 방지

## Goal

- Windows 체크아웃에서도 v3 모델 자산의 크기와 SHA-256을 유지한다.

## Plan

- [x] 실패 원인 및 적용 범위 확인
- [x] Git 속성 설정
- [x] CRLF 설정을 적용한 임시 체크아웃 검증

## Progress

- [오류 분석](032-windows-cli-asset-size-analysis.md)에서 CRLF 변환으로 ball 스키마가 294바이트에서 295바이트로 늘어나는 것을 확인했다.
- v3 manifest의 자산 경로 186개에 `-text` 적용을 확인했다. `core.autocrlf=true` 임시 체크아웃에서 JSON/SVG 자산 29개의 크기와 SHA-256이 모두 manifest와 일치했다.

## Decisions

- v3 manifest가 크기와 SHA-256으로 검증하는 assets 디렉터리에만 적용한다.

## Pending

- 로컬에 Windows 러너가 없어 패키지 실행은 [배포 전 점검 목록](../../../pre-release.md)에 기록했다.

## Issues

- 없음

## Change Log

- 2026-12-07 — 구현 및 로컬 검증 완료
- 2026-12-07 — 수정 커밋 `efe2acf6` 생성, 로컬과 원격 `v0.1.0-alpha` 태그 삭제 확인
