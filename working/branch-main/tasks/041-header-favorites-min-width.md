# 좁은 화면의 즐겨찾기 최소 폭 보장

## Goal

- 좁은 화면에서 즐겨찾기 열을 12rem 보장하고 명령어 창이 왼쪽으로 밀리게 한다.

## Plan

- [x] `.polo-header` 열 정의 확인
- [x] 오른쪽 열 최소 폭을 12rem으로 지정
- [x] 웹 빌드 검증

## Progress

- 오른쪽 열을 `minmax(12rem, 1fr)`로 변경했다.

## Decisions

- 분기점 없이 왼쪽 빈 열이 먼저 줄어들고, 그 뒤 명령어 창이 줄어든다.

## Pending

- 없음

## Issues

- 없음

## Change Log

- 2026-12-31 — 작업 시작
