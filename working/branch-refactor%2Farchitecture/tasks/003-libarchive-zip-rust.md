### libarchive ZIP 추출기를 순수 Rust로 교체

- [x] ZIP crate를 추가하고 의존성 잠금 파일을 갱신한다.
- [x] 현재 크기·경로·항목·암호화·일반 파일 제한을 보존하며 libarchive FFI를 제거한다.
- [x] Rust 빌드로 전환을 확인하고 배포 런타임 구성을 점검한다.

- 검증 순서: ZIP 리더 API 및 압축 기능 확인 → 추출 검증 보존 → 네이티브 컴파일 → CI·패키징의 libarchive 준비 제거 여부 확인. ZIP 교체는 모델 설치에 영향을 준다.

- `zip` 2.4.2의 Stored/Deflate만 활성화하고 경로·이름·중복·항목 1024개 미만·아카이브 및 해제 데이터 512 MiB 제한·암호화·특수 파일·선언 크기 검사를 유지했다. 압축 데이터는 스트리밍 추출한다. `libarchive` 직접 링크와 Windows vcpkg 설치/DLL 복사 단계를 제거했다.
- Rust CLI `cargo check --offline --locked`와 실제 `cargo build --locked`를 통과했다. 빌드는 기존 QTKit arm64 링크 경고를 냈으며, 해당 경고는 이번 변경으로 유발되지 않았다. Rust 테스트는 실행하지 않았다.
- 현재 모델 설치 잠금은 `store_lease::Lock::open`에서 시스템 SQLite 연결 후 `BEGIN IMMEDIATE` 트랜잭션을 유지해 다른 프로세스의 쓰기를 직렬화한다. 크로스플랫폼 파일 잠금은 `fs4` 같은 추상화가 OS별 파일 잠금 API를 래핑하는 방식이며 SQLite 제거 시 동시 설치·삭제·lease 동작과 잠금 실패 정리가 대체 구현에 필요하다. 이번 변경에서는 SQLite 잠금을 교체하지 않았다.
- CLI의 `#[cfg(unix)] signal()`은 Unix SIGINT(Ctrl-C)에서 취소 원자 플래그를 설정하는 POSIX C API 호출이다. Windows는 이 핸들러를 컴파일하지 않는다. 런타임 파일명 선택은 macOS `.dylib`, Windows `.dll`, Linux `.so`를 실행 파일 옆에서 읽도록 고르는 코드다.
- 현재 런타임 파일은 deploy에서 연결 가능할 뿐 아니라 `scripts/build-native.mjs`가 빌드 OS에 맞는 `onnxruntime-node` 바이너리를 이름을 정규화해 `out/native`에 복사하고, Electron 리소스 설정이 이를 포함한다. OS matrix별 배포 빌드가 각 파일을 만든다. 변경 후에도 해당 흐름을 유지하며 libarchive 런타임 단계만 제거했다.
