# 성능 측정 작업 추가

## Goal

- 잠정 사양을 확인할 수 있도록 Windows와 macOS에서 디코딩·분석 시간과 메모리를 재는 스크립트와 GitHub Actions 작업을 만든다.

## Plan

- [x] 측정용 영상 생성과 측정 스크립트 작성
- [x] 수동 실행 작업 파일 작성
- [x] 이 컴퓨터(macOS)에서 전체 측정과 작업 파일 문법 확인

## Progress

- `node scripts/measure-performance.mjs`는 디코딩, 모델 5종(30프레임, 3회), 저장하지 않는 30초 영상(1회)을 재고 `out/performance`에 JSON과 표를 남긴다. `--runs`, `--models`, `--output`, `--skip-long`을 쓸 수 있다.
- `.github/workflows/measure-performance.yml`은 수동으로만 실행한다. 측정 후 데스크톱 앱을 빌드해 `test:desktop`도 실행한다.
- Apple A18 Pro, 메모리 8GB에서 전체 2분 11초가 걸렸다.

| 항목 | 프레임 | 중앙값 | 최대 메모리 |
| --- | ---: | ---: | ---: |
| 디코딩과 저장 | 30 | 0.25초 | 176MB |
| yolo11n-ball | 30 | 1.5초 | 221MB |
| yolo11m-ball | 30 | 4.98초 | 644MB |
| yolo11x-ball | 30 | 12.79초 | 882MB |
| mediapipe-pose-lite | 30 | 0.78초 | 119MB |
| mediapipe-pose-heavy | 30 | 1.26초 | 293MB |
| 30초 영상, yolo11n-ball | 1,800 | 53.9초 | 392MB |

## Decisions

- 저장소에 공개할 샘플 영상이 없어 기존 의존성 `mediabunny`로 합성 영상을 만든다.
- 공용 실행 환경은 속도 편차가 있어 합격 기준을 두지 않고 PR 검사에도 넣지 않는다.
- 가속 장치 유무에 결과가 달라지지 않도록 CPU로만 잰다.

## Issues

- GitHub Actions와 Windows에서는 실행하지 않았다. Windows 메모리는 PowerShell로 재며 이 부분도 확인하지 못했다. [배포 전 점검 목록](../../../pre-release.md)에 기록했다.
- 합성 영상에는 사람이 없어 자세 분석 시간은 실제 영상과 다를 수 있다.
- 화면 재생 속도, Windows 10, macOS 14, 메모리 8GB인 Windows는 이 작업으로 확인할 수 없다.

## Change Log

- 2026-12-25 — 작성 및 macOS 시험 완료
