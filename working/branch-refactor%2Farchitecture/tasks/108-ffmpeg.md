### FFmpeg 라이브러리 디코더 연결

- [x] 기존 Rust 프레임 계약과 FFmpeg 라이브러리 빌드 구성을 확인한다.
- [x] FFmpeg 라이브러리로 WebM 및 기존 영상 디코딩을 직접 연결한다.
- [x] macOS에서 문제 WebM 분석 실행을 확인하고 작업 기록을 갱신한다.

- 사용자가 다른 세션에서 FFmpeg 라이브러리 사용을 지시한 사실을 확인했으며 순수 Rust 코덱 탐색 대신 해당 지시를 따른다. 시스템 FFmpeg 실행 파일은 사용하지 않는다.

- FFmpeg 라이브러리의 Rust 바인딩을 추가하고 기존 Rust CLI의 디코딩을 라이브러리 호출로 교체했다. 동적 라이브러리로 문제 WebM 분석이 성공했으며 시스템 FFmpeg 설치 의존성을 없애기 위한 정적 빌드를 진행 중이다. 기존 AVFoundation 별도 디코더는 제거했다.
- FFmpeg 라이브러리를 정적 빌드해 Rust CLI에 직접 연결했다. 문제였던 VP8 WebM의 공 모델 분석 1프레임과 JSON 결과 저장이 macOS에서 통과했다. 실행 파일은 별도 FFmpeg 실행 파일이나 시스템 FFmpeg 공유 라이브러리를 요구하지 않는다. 이전 WebM 2단계 기록은 해결됐다.
- FFmpeg 정적 빌드에는 기존 `rust-objcopy`의 libLLVM 경고 및 macOS SDK의 QTKit 아키텍처 경고가 있었으나 빌드와 실행은 성공했다. 기존 CLI 진입점 전환 전체는 별도 미완료 작업으로 유지한다.
