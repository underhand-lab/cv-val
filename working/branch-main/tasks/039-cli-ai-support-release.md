# CLI AI 지원 보완과 v0.1.2-alpha 릴리스

## Goal

- CLI 도움말과 AI 에이전트용 안내를 보완하고 `0.1.2-alpha`로 배포한다.

## Plan

- [x] 1단계: 명령별 `--help`와 에이전트 안내 문서 작성
- [x] 2단계: 버전과 릴리스 노트 갱신, 로컬 검증
- [ ] 3단계: `review/0.1.2-alpha` 태그 검토 후 `main` push, 릴리스 확인

## Progress

- `npm test`, `npm run typecheck` 통과.

## Decisions

- 안내 문서는 `docs/guide/ai-agents.md` 하나로 관리하고 CLI 배포본에 `AGENTS.md`로 복사한다.

## Pending

- 릴리스 확인

## Issues

- [038](038-cli-read-pipeline-result.md)의 네이티브 빌드 재사용 문제는 그대로다.

## Change Log

- 2026-12-31 — 작업 시작
