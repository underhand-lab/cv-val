# service 플러그인 관리와 활성 데이터 재분석

## Goal

- service 모드에서 플러그인 수명과 활성 CVValData 결과를 연결해 설치 직후 분석을 실행한다.

## Plan

- [x] service 프로세스의 플러그인 저장소·캐시·동시성 관리 위치를 정한다.
- [x] 설치·제거·교체 후 Wasm 캐시 무효화와 설치 이벤트를 연결한다.
- [x] 활성 데이터 세션에서 완료된 1차 결과 snapshot 및 버전을 식별한다.
- [x] 플러그인 설치가 완료되면 호환되는 활성 결과에 2차 분석을 실행한다.
- [x] 결과를 올바른 데이터 세션에 적용하고 설치/시작/완료/실패 이벤트를 보낸다.
- [x] 데이터 세션이 없거나 결과가 호환되지 않을 때 등록만 수행하고 이후 1차 분석 완료 시 실행한다.
- [x] 동시 실행, 취소, 데이터 교체, 설치 취소 시 오래된/부분 결과가 적용되지 않도록 한다.

## Progress

- 현재 service와 렌더러 데이터 소유권 차이는 [Wasm 플러그인 계약](../../../docs/analysis/wasm-plugin-contract.md)에 기록되어 있다.
- service는 install/list/remove operation과 분석 중 plugin-status 이벤트를 제공한다. 분석 결과와 설치 후 재실행 응답에 `sessionId`, `analysisVersion`, `analysisTools`, `pluginErrors`를 포함한다.
- 활성 파이프라인 snapshot은 service 상태에 보관한다. 설치 결과는 요청 sessionId가 활성 세션과 일치할 때만 생성하며, 렌더러도 반환 sessionId/version을 확인한 뒤 적용한다.
- 동시 service operation은 기존 active guard를 공유한다. 취소 시 Wasmtime epoch interrupt를 사용하고 결과 객체는 플러그인 호출 완료 후에만 전달한다.

## Decisions

- 결과 반영에는 request/response의 sessionId와 analysisVersion을 사용한다.
- 완료 이벤트는 결과 저장이 성공한 뒤 보낸다.

## Pending

- 없음.

## Issues

- 없음.

## Change Log

- 2026-12-03 — 작업 정의.
- 2026-12-03 — service 플러그인 operation, 활성 snapshot 재실행 및 상태 이벤트 구현.
