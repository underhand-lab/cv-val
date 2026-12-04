### 웹 ONNX Runtime WASM 연결

- [x] WASM 없는 실행기의 지원 범위와 기존 자산을 확인한다.
- [x] WebGPU 런타임의 로더와 WASM 경로를 웹 워커에 연결한다.
- [x] YOLO11L Ball의 GPU 실행과 CPU 폴백 및 웹 빌드를 검증한다.

- 실행 순서: 제공자별 런타임 경로 연결 후 실제 GPU 모델 초기화·추론을 먼저 확인하고, 폴백 및 웹 빌드를 확인한다. 기존 모델 전처리·후처리와 WebGL 단계는 유지한다.

- WASM 없는 ONNX.js의 순수 JS CPU 및 WebGL 경로는 존재하지만 현재 WebGL 경로가 YOLO의 int64를 거부해 확인된 요건을 충족하지 않는다. 이미 설치된 ONNX Runtime의 WebGPU용 asyncify 로더와 WASM을 Vite URL로 전달하고 해당 런타임 환경에 설정했다. 의존성 추가는 없다.
- Apple A18 Pro Chrome에서 합성 ONNX 모델은 WebGPU로 2프레임 실행되고, YOLO11L/n Ball은 이전 WASM 로딩 오류 없이 초기화되나 추론 시 저장 버퍼 요구 11개가 장치 한도 10개를 초과해 WebGL을 거쳐 CPU WASM에서 2프레임을 완료한다. 웹 빌드는 성공했다. 실제 사용자 브라우저와 배포 환경은 미검증이다. GPU 버퍼 제한은 [배포 전 점검 목록](../pre-release.md)에 기록했다.
