### Rust CLI 실행 경로 점검

- [x] 기본 패키지 전처리와 GPU·CPU 선택을 확인한다.
- [x] Electron 개발 실행 및 Rust 빌드·OS 의존성을 확인한다.
- [x] 필요한 대표 검증을 수행하고 결과와 한계를 기록한다.

- 기본 YOLO 10종은 패키지의 prepare.wasm을, 자세 3종은 패키지의 Wasm 백엔드를 사용한다. 앱 내장 builtin 전처리 단계는 사용하지 않는다.
- Rust ONNX는 CPU 제공자만 선택하고 자세 Wasm도 CPU 엔진을 선택한다. GPU 선택·실패 폴백은 구현되지 않았다. [배포 전 점검 목록](../pre-release.md)의 GPU 검증 항목을 참조한다.
- dev:electron은 JS 워커만 빌드하며 기존 out/native 서비스와 런타임이 둘 다 있을 때만 Rust 서비스를 사용한다. 없는 경우 JS 경로로 폴백하며 오래된 산출물을 사용할 수 있다. build:native를 선행하도록 package.json을 수정하면 빌드 누락은 해결되나 GPU 지원은 해결되지 않는다. 이번 요청은 점검이므로 제품 코드를 변경하지 않았다.
- Rust는 FFmpeg 네이티브 의존성, 플랫폼별 ONNX Runtime 라이브러리, Unix 전용 signal 코드를 사용한다. 다른 OS에서의 빌드 및 실행은 검증하지 않았다.
- macOS 기존 네이티브 산출물로 Electron NativeAnalysis 어댑터의 YOLO 실행, 재사용 및 설치 경로 검증 통과. Electron UI를 통한 dev:electron 전체 실행, 산출물 없는 신규 환경, GPU/CPU 장치별 실측은 수행하지 않았다.
