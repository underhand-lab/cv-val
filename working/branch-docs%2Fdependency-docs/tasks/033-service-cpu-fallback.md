# Rust service 내부 CPU 재시도

## Goal

- ONNX Runtime 초기화 충돌 후 service 모드가 요청을 CPU에서 재시도한다.

## Plan

- [x] service의 요청 처리 및 종료 경로를 확인한다.
- [x] Rust service에 작업 프로세스 관리와 CPU 재시도를 추가한다.
- [x] Electron의 중복 재시도를 제거한다.
- [x] 로컬에서 정상 분석과 CPU 재시도를 검증한다.

## Progress

- Rust CLI 빌드, CLI 분석 smoke test, Electron 번들, Node 타입 검사, macOS arm64 Desktop smoke test가 통과했다.
- 임시 ONNX Runtime 테스트 라이브러리에서 GPU 세션 생성 직전 SIGABRT를 발생시켰다. 충돌 직후 CPU 작업 프로세스가 실제 런타임을 로드했고, 같은 서비스 연결의 분석 및 후속 요청과 취소 검사가 통과했다.

## Decisions

- service가 작업 프로세스의 종료 상태와 기존 ONNX 초기화 단계 파일을 확인한다. 초기화 충돌이면 CPU 작업 프로세스로 한 번 전환하고 취소되지 않은 요청을 재전송한다.
- Electron의 WebGPU 오류 문자열 기반 재시도를 제거했다. 서비스 종료 시 표준 입력을 닫아 Rust가 작업 프로세스와 임시 파일을 정리할 수 있게 했다.

## Pending

- 없음.

## Issues

- 작업 프로세스가 비정상 종료되면 메모리에 있던 이전 분석 상태와 모델 세션 캐시가 초기화된다. 현재 요청을 재시도해 상태를 다시 채운다.
- Linux x64 Xvfb에서의 실제 어댑터 오류와 서비스 복구는 [배포 전 점검 목록](../../../pre-release.md#배포-전-품질성능-확인)에 연결했다.

## Change Log

- 2026-12-06 — 작업 시작
- 2026-12-06 — service 내부 CPU 전환 구현과 로컬 검증을 완료했다.
