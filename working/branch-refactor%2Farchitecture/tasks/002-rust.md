### Rust 저장소 파일 잠금 및 공통 배포 스크립트

- [x] SQLite 트랜잭션 잠금을 `fs4` 파일 잠금으로 교체하고 Cargo 잠금 파일을 갱신한다.
- [x] `package.json`에 로컬·배포 공용 Electron/CLI 패키징 명령을 정의하고 deploy가 이를 호출하게 한다.
- [x] Rust 컴파일, 패키지 스크립트와 workflow 연결을 확인하고 ONNX·signal 대안을 기록한다.

- 기존 잠금 호출부는 유지해 모델 설치·삭제·lease 동기화 경계를 보존한다. 배포는 기존 OS matrix를 유지하고 로컬과 동일한 npm 명령을 쓴다.

- `store_lease::Lock`은 SQLite FFI 대신 `fs4`의 OS 간 파일 잠금을 사용한다. `store.lock` 핸들을 보유하는 동안 잠기고 Drop 시 OS가 해제한다. SQLite의 120초 경합 대기와 맞춰 25ms 간격으로 재시도하고 타임아웃한다. 기존 `store-lock.sqlite` 데이터 파일은 사용하지 않으며 사용자 데이터에서 지우지 않는다.
- `package:electron`은 `build:electron`과 Electron Builder 패키징을 묶고 `dist`가 이를 호출한다. `dist:cli`는 `build:cli` 후 기존 `package:cli`를 호출한다. deploy workflow는 두 npm 명령을 직접 사용하며 OS matrix는 유지한다. npm script JSON 및 workflow YAML 파싱 통과. 실제 패키징/deploy는 실행하지 않았다.
- `ort`는 Microsoft ONNX Runtime을 Rust에서 호출하는 바인딩이며 ORT 본체는 Rust 전용 구현이 아니다. 독립 Rust 엔진 `tract`는 ONNX 실행을 지원하고 upstream 문서상 CPU와 Metal/CUDA 실행기를 제공한다. 대체 시 현재 v3 모델의 연산자 지원·수치 일치·추론 속도를 비교해야 한다. 현재 요청은 조사이며 엔진은 교체하지 않았다.
- CLI의 POSIX `signal()` 호출은 cross-platform `ctrlc` crate 핸들러로 대체할 수 있다. 현재 취소는 SIGINT만 다루므로 `ctrlc` 전환은 Windows Ctrl-C도 지원하는 방향이다. Unix SIGTERM까지 처리해야 한다면 별도 Unix 신호 처리 범위를 정의해야 한다. 이번 변경에는 포함하지 않았다.
- `CARGO_TARGET_DIR=out/native-build cargo check --bin cvval-cli --locked --offline` 및 `cargo build --release --bin cvval-cli --locked --offline` 통과. 기존 QTKit arm64 링크 경고 1건이 있으나 종료 코드는 0. 워크플로 패키징은 실행하지 않았다.
