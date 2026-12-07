# 빌드 중 FFmpeg configure 로그 수집

## Goal

- Windows 네이티브 빌드에서 FFmpeg configure 로그를 빌드 실패와 함께 Actions 출력에 남긴다.

## Plan

- [x] 기존 사후 검색으로 로그를 찾지 못한 원인을 확인한다.
- [x] Cargo 빌드 중 config.log를 감시하고 발견 시 출력한다.
- [x] 실패 시 재검색과 미생성 메시지를 추가한다.
- [x] 구문 및 diff 검증과 작업 기록을 갱신한다.

## Progress

- 기존 단계는 Cargo 빌드 프로세스가 실패해 종료된 뒤 워크스페이스에서 검색했다. 첨부 Actions 출력에 `No FFmpeg configure config.log found in the workspace.`가 나타난 것으로 보아 configure 로그가 빌드 종료 전에 정리되었거나 Cargo의 임시 빌드 디렉터리 아래 생성됐을 가능성이 있다.
- `build-native.mjs`에서 Windows 빌드 중 Cargo 대상 디렉터리의 FFmpeg `config.log` 파일을 주기적으로 검색해 발견 즉시 출력하도록 했다. 실패 처리에서도 다시 검색한다.

## Decisions

- 로그 감시는 Windows 빌드에만 켠다. 다른 플랫폼 빌드 경로에는 영향을 주지 않는다.

## Pending

- 없음.

## Issues

- `node --check`와 `git diff --check`는 통과했다. Windows Actions에서 실제 `config.log`가 감지되는지는 다음 CI 실행에서 확인해야 한다.
- 기존 오류 로그에서 확인된 직접 실패는 FFmpeg configure의 `cl.exe` 테스트가 실행 파일을 만들지 못한 것이다. MSVC 또는 링커 선택 문제일 가능성은 있으나 세부 원인은 config.log 확보 전까지 추정이다.

## Change Log

- 2026-12-07 — 로그 감시 구현 및 정적 확인 완료
