# 프론트엔드와 백엔드 의존성 그래프

## Goal

- 각 계층의 의존성과 연결 경계를 Mermaid로 문서화하고 변경 시 문서 갱신 규칙을 추가한다.

## Plan

- [x] 진입점, 모듈 참조, 패키지 선언 확인
- [x] 의존성 그래프와 문서 링크 추가
- [x] 문서 갱신 규칙 추가 및 결과 검증

## Progress

- [의존성 문서](../../../docs/dependency-graphs.md)에 Mermaid 그래프 두 개를 추가하고 README와 아키텍처 문서에서 연결했다.
- [AGENTS.md](../../../AGENTS.md)에 의존성 변경 시 문서를 함께 갱신하는 규칙을 추가했다.
- 문서 링크, 두 Mermaid 그래프의 노드 참조, `git diff --check`를 검증했다.

## Decisions

- 주요 내부 모듈과 실행 시 직접 의존성을 그래프에 표시하고 전체 패키지 목록은 매니페스트와 잠금 파일로 연결한다.
- 독립 Rust CLI와 Electron의 Rust 서비스 및 JS 워커 경로를 명시한다.

## Pending

- 없음

## Issues

- 로컬 Mermaid 렌더러가 없어 화면 렌더링 확인은 수행하지 않았다.
- 작업 시작 전에 temp.md에 로컬 변경이 있었다.

## Change Log

- 2026-12-05 — 작업 시작 및 완료
