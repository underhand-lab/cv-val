# Windows FFmpeg 컴파일러 옵션 오류 분석

## Goal

- GitHub Actions Windows 빌드의 직접 원인과 옵션 유입 경로를 확인한다.

## Plan

- [x] 첨부 로그에서 최초 실패 확인
- [x] 로컬 빌드 설정에서 옵션 유입 경로 추적
- [x] 수정 방향과 분석 결과 기록

## Progress

- 첨부 로그에서 FFmpeg configure가 실행한 `cl.exe`가 `-mtune=native`를 D8043으로 거부한 것을 확인했다. 기본 C 컴파일 검사에서 실패한 뒤 Cargo가 101을 반환했다.
- 로컬 Cargo 캐시의 `ffmpeg-sys-next 9.1.1`에서 네이티브 빌드의 기본 `-march=native` 및 `-mtune=native` 주입 경로를 확인했다.

## Decisions

- Windows의 `Build shared native runtime` 단계에 `FFMPEG_MARCH`와 `FFMPEG_MTUNE`을 모두 빈 문자열로 전달하면 두 옵션을 생략할 수 있다. 이번 요청에서는 원인 분석만 수행했다.

## Pending

- 없음.

## Issues

- Windows 변경 적용 후 CI 통과 여부는 이번 분석에서 검증하지 않았다. [기존 배포 전 점검 목록](../../../pre-release.md)을 참고한다.

## Change Log

- 2026-12-07 — 작업 시작
- 2026-12-07 — 로그와 의존성 소스 대조 완료
