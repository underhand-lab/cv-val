### 웹 WebGPU WASM 로딩 오류 확인

- [x] YOLO 패키지와 ONNX Runtime의 제공자별 자산 경로를 확인한다.
- [x] 개발 서버에서 실제 응답과 가능한 재현을 확인해 원인을 분리한다.
- [x] 결과와 검증 한계를 기록한다.

- Apple GPU Chrome에서 YOLO11L Ball을 실제 실행해 WebGPU 실패와 WebGL의 int64 미지원 후 WASM 폴백을 재현했다. 두 프레임은 최종 CPU WASM으로 처리되었다.
- `pipeline-worker.ts`는 `onnxruntime-web/wasm` 인스턴스의 `env.wasm.wasmPaths`만 설정한다. WebGPU는 별도로 번들된 런타임의 환경을 사용하고 Vite 최적화 경로 `/cv-val/node_modules/.vite/deps/ort-wasm-simd-threaded.asyncify.wasm`을 요청한다. 이 위치에 파일이 없어 HTML이 반환되며 WASM 매직 바이트 오류가 발생한다. `onnxruntime-web/dist`에는 해당 asyncify WASM이 존재한다. 패키지의 전처리·후처리 WASM도 별도 요청되며 이번 오류의 직접 출처가 아니다.
- 사용자 브라우저의 실제 네트워크 요청은 확인하지 못했으나 동일 프로젝트와 모델에서 같은 오류를 재현했다. 조사 요청에 따라 제품 코드는 수정하지 않았다. GPU 가속 및 CPU 폴백 검증은 [배포 전 점검 목록](../pre-release.md)을 참고한다.
