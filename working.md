# Current Task

## Goal

* React hook lint warning을 제거한다.

## Plan

* [x] 현재 `working.md`와 `npm run lint` warning 목록을 확인한다.
* [x] 경고 발생 파일을 읽고 원인을 파악한다.
* [x] hook dependency, cleanup ref capture, 불필요한 eslint-disable을 수정한다.
* [x] `npm run lint`를 재실행해 warning 0개를 확인한다.
* [x] `working.md`를 갱신하고 완료 처리한다.

## Progress

* `npm run lint` 기준 React hook warning 22개를 확인했다.
* cleanup ref capture, hook dependency, unnecessary dependency, unused eslint-disable warning을 수정했다.
* `npm run lint`가 warning 없이 통과했다.
* `npm run build:web`가 통과했다.

## Decisions

* 동작 변경을 최소화하고 React hook lint warning 제거 범위만 수정한다.
* 사용자 요청 없이 기능 리팩토링이나 API 변경은 하지 않는다.

## Pending

* None.

## Issues

* `npm run build:web`는 통과했지만 기존 Vite chunk size warning이 남아 있다.

## Change Log

* 2026-07-28: Started React hook warning cleanup.
* 2026-07-28: Completed React hook warning cleanup.
