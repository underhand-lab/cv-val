# 데스크톱 자세 분석 ONNX 전환

## Goal

- 네이티브 CLI와 데스크톱의 자세 분석에서 추론을 ONNX Runtime으로 실행한다. 웹과 모바일의 실행 방식은 유지한다.

## Plan

- [x] 추론을 호스트에 맡기는 전·후처리 Wasm 엔진 빌드
- [x] 모델 변환 스크립트와 변환
- [x] Rust 호스트 연결과 장치 자동 선택 적용
- [x] 패키지 형식 확장과 웹의 새 파일 제외
- [x] Lite·Full·Heavy 패키지 갱신(3.1.0 → 3.2.0)
- [x] CLI·데스크톱·웹 검증

## Progress

- 패키지의 `engine.onnx`에 전·후처리 엔진과 모델을 선언한다. 규격은 [wasm-abi.md](../../../docs/model-packages/wasm-abi.md)에 있다.
- 전·후처리는 웹 엔진과 같은 C++ 소스를 쓴다. 소스를 바꾼 뒤 다시 빌드한 Lite 웹 엔진은 배포된 파일과 바이트까지 같다.
- 관절 모델은 매 프레임 실행하므로 007의 장치 자동 선택을 쓰고, 검출 모델은 드물게 실행하므로 CPU로 고정했다.

Apple A18 Pro, 1080x1920 41프레임, CLI 전체 시간(초). 전환 후는 3회다.

| 모델 | 전환 전 | 전환 후 |
|---|---:|---:|
| Lite | 43.9 | 1.1~1.2 |
| Full | 50.1 | 1.2~1.2 (이상값 4.3) |
| Heavy | 실패 | 2.3~2.5 (이상값 7.6) |

- Heavy 451프레임은 NPU를 자동 선택해 10.1초, CPU 고정은 17.4초였다.
- 실제 Electron 앱에서 디코딩을 포함해 Lite 3.8초, Full 2.7초, Heavy 3.6초였고 41프레임 모두 검출했다.
- 좌표는 009에서 검증한 측정 도구의 결과와 세 모델 모두 완전히 같았다. 기존 엔진과의 차이는 009에 있다.
- 통과: Rust 테스트, `typecheck`, `test:cli`, `test:cli:analyze`, `test:cli:models`, `test:cli:options`, `test:data`, `test:contracts`, `test:desktop`, Chrome 웹 자세 분석. Chrome 분석은 새 파일 세 개를 숨겨도 통과했다.
- `engine.onnx`가 없는 이전 패키지는 기존 엔진으로 분석된다.

## Decisions

- 가중치는 원본처럼 16비트로 저장했다. 값이 바뀌지 않는 가중치만 변환했다.
- 패키지 크기는 Lite와 Full이 각각 약 9MB, 12MB, Heavy가 약 34MB 늘었다.
- 기존 브리지는 바꾸지 않았다. 그래서 네이티브에서도 사용하지 않는 `.task` 파일을 한 번 읽는다.

## Rebuild

```sh
bash scripts/model-packages/build-pose-onnx-engine.sh
python scripts/model-packages/convert-pose-onnx.py public/external/models/mediapipe/pose_landmarker_lite.task out/pose-onnx/lite
python3 scripts/model-packages/add-pose-onnx.py public/external/models/v3 out/pose-onnx/pose-onnx-engine.wasm out/pose-onnx --version 3.2.0
```

변환은 lite·full·heavy에 각각 실행한다. 엔진 빌드에는 Docker가, 변환에는 스크립트에 적힌 Python 패키지가 필요하다.

## Pending

- 없음

## Issues

- 추적 중에는 작은 수치 차이가 커져 기존 엔진과 관절 위치가 평균 4~5px 달라질 수 있다. 009에 원인과 비교가 있다.
- 다른 OS, 이전 Heavy 패키지, 모바일 번들 크기는 [배포 전 점검 목록](../../../pre-release.md)에 기록했다.

## Change Log

- 2026-12-25 — 구현과 검증 완료
