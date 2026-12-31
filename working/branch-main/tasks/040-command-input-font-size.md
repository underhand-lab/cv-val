# 명령어 입력창 글자 크기 16px 지정

## Goal

- 모바일에서 입력창 포커스 시 화면이 확대되지 않도록 웹·모바일 명령어 입력창을 16px로 지정한다.

## Plan

- [x] 현재 글자 크기와 Git 이력 확인
- [x] `AppPage.css`에 16px 규칙 추가
- [x] 웹 빌드 검증

## Progress

- 명시 지정 없이 15px를 상속하고 있었다.

## Decisions

- 데스크톱 타이틀바의 13px는 유지한다. 뒤에 선언된 동일 우선순위 규칙이 덮어쓴다.

## Pending

- [배포 전 점검 목록](../../../pre-release.md)의 모바일 실기기 확인

## Issues

- 명령어 도움말의 예시 입력창(`.polo-command-help-detail input`)은 `font: inherit`이며 범위 밖이라 수정하지 않았다.

## Change Log

- 2026-12-31 — 작업 시작
