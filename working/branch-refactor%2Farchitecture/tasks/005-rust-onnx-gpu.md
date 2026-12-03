### Rust ONNX GPU 자동 선택

- [x] ONNX 세션에서 GPU 우선 장치 정책과 CPU 폴백을 적용한다.
- [x] Rust 네이티브 빌드로 API 호환성을 확인한다.
- [x] 런타임 제공자 조건 및 장치 실측 한계를 기록한다.

- 실행 흐름: ONNX Runtime의 GPU 우선 장치 선택 정책으로 세션을 만들고, 선택이 실패하면 CPU 장치 세션을 만든다. GPU 우선 세션 생성이 실패하면 CPU 장치로 다시 연다. macOS arm64용 공식 ONNX Runtime은 CoreML 제공자를 포함할 수 있지만, CUDA·DirectML 등 다른 OS의 GPU 실행도 해당 제공자를 포함한 공유 라이브러리가 필요하다. `cargo check --manifest-path backend/rust/native/Cargo.toml --bin cvval-cli --locked` 통과. GPU 장치에서 실제 추론은 확인하지 않았다.

# Current Task
