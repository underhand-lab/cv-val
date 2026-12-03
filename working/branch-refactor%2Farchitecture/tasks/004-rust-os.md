### Rust 백엔드 OS 의존성 정책 및 점검

- [x] Rust 백엔드의 OS 의존 라이브러리 배제 지침을 추가한다.
- [x] 직접 링크·플랫폼 전용 코드·OS별 런타임을 식별한다.
- [x] 호환성 유지 개선안과 미검증 플랫폼을 작업 기록에 남긴다.

- 점검 범위: `backend/rust/native/Cargo.toml`, Rust 소스의 FFI·`cfg`, 배포 워크플로의 네이티브 라이브러리 준비 단계. 의존성 교체는 요청 범위에 포함하지 않는다.

- 위반 및 OS별 요소: `store_zip.rs`는 `libarchive`를 직접 링크하고 Windows CI에서 vcpkg 설치와 DLL 복사를 요구한다. `store_lease.rs`는 시스템 `sqlite3`를 직접 링크한다. CLI는 Unix `signal()` FFI와 OS별 ONNX 라이브러리 파일명을 갖는다. `ffmpeg-next`는 FFmpeg 네이티브 소스를 OS별로 빌드하고, `ort`는 ONNX Runtime 공유 라이브러리를 OS별로 번들한다. 마지막 두 라이브러리는 세 OS 지원을 위한 별도 빌드/런타임 구성이 필요하며 단일 OS 전용 라이브러리는 아니지만, 순수 Rust만 허용하는 엄격한 정책이라면 역시 제외 대상이다.
- 개선안: ZIP은 순수 Rust ZIP 리더로 바꿔 libarchive FFI와 Windows DLL 단계를 제거한다. store 잠금은 기존 동시성 계약을 확인한 뒤 크로스플랫폼 파일 잠금 추상화 또는 원자적 잠금 파일로 대체한다. Unix signal 처리는 cross-platform Ctrl-C 추상화로 감싼다. FFmpeg는 기존 FFmpeg WebAssembly를 JS/Electron 경로에서 사용하거나, 제한된 Rust 디코더로 대체할 수 있으나 포맷 지원·속도·메모리 영향을 검증해야 한다. ONNX Runtime은 현재 OS별로 번들하는 정책을 유지하거나 JS ONNX Runtime으로 실행 계층을 옮길 수 있지만 GPU 제공자와 Electron 연동이 달라져 모델별 검증이 필요하다.
- `cargo check`는 현재 macOS에서 통과했으나 Windows/Linux 타깃 빌드는 실행하지 않았다. 이번 작업은 지침 추가와 점검이며 의존성·제품 코드 교체는 하지 않았다.
