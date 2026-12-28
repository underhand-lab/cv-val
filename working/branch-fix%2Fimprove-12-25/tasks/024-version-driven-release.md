# package.json 버전 기준 릴리스

## Goal

- `package.json` 버전에 해당하는 태그가 없을 때만 빌드하고, 성공하면 태그와 Release를 만든다.

## Plan

- [x] `deploy.yml` 트리거와 job 의존성 수정
- [x] 릴리스 절차 문서 갱신
- [x] YAML 문법 확인

## Decisions

- 판정 기준은 "마지막 태그와 다름"이 아니라 "`v<버전>` 태그 없음"이다. 버전이 뒤처진 상태에서 기존 버전을 다시 릴리스하지 않는다.
- `v*` 태그 트리거는 제거했다. 개인 토큰으로 만든 태그가 워크플로를 다시 실행하지 않게 한다.
- GitHub Pages 배포도 전체 빌드 성공 뒤에 실행한다.

- 현재 버전을 마지막 태그에 맞춰 `0.1.0-alpha`로 변경했다(`package.json`, `package-lock.json`).

## Pending

- 실제 Actions 실행은 `main` 반영 뒤에만 확인할 수 있다.

## Change Log

- 2026-12-28 — 작업 완료
