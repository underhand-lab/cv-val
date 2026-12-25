# README 잠정 사양 추가

## Goal

- README에 데스크톱·모바일의 잠정 사양을 넣는다.

## Plan

- [x] 빌드 설정과 실행 파일의 최소 OS 확인
- [x] 모델별 분석 시간과 메모리 측정
- [x] README에 근거와 추정 여부를 구분해 작성

## Progress

- ONNX Runtime 라이브러리의 최소 macOS는 14, Electron은 12다. 분석에 둘 다 필요하므로 14로 정했다.
- 배포 설정은 Windows, macOS arm64, Android다. Intel Mac과 Linux 데스크톱은 없다.
- 모델별 수치는 `batter.mov`(1080x1920, 41프레임)를 CPU로 1회씩 분석한 값이다.

## Issues

- 권장 CPU·메모리와 Windows 사양은 추정값이다. 확정에 필요한 측정은 [배포 전 점검 목록](../../../pre-release.md)에 기록했다.

## Change Log

- 2026-12-25 — 작성 완료
