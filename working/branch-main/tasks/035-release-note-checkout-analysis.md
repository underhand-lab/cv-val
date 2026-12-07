# 태그 릴리스 본문 누락 분석

## Goal

- v0.1.0-alpha 릴리스에 latest.md 대신 자동 변경 사항이 기록된 이유를 확인한다.

## Plan

- [x] 태그의 릴리스 노트 파일 확인
- [x] 태그 워크플로의 릴리스 단계와 자동 생성 조건 확인
- [x] 원인과 수정 지점 기록

## Progress

- 로컬 v0.1.0-alpha 태그에 `docs/release-note/latest.md`가 2,380바이트로 포함되어 있다.
- 태그 및 현재 워크플로의 `create-release` job에는 체크아웃이 없다. 빌드 아티팩트를 내려받아도 저장소의 릴리스 노트 파일은 생기지 않는다. `hashFiles`가 빈 문자열을 반환해 `generate_release_notes`가 활성화된다.

## Decisions

- 원인 분석 범위에서 작업했다. 수정 지점은 `create-release`의 체크아웃 단계다.

## Pending

- 없음

## Issues

- 없음

## Change Log

- 2026-12-07 — 태그 파일과 배포 워크플로 대조 완료
