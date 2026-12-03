### 현재 Rust 네이티브 CLI에 맞춰 문서 갱신

- [x] 저장소 아키텍처, CLI, 프레임 및 모델 ABI 문서에서 구형 실행 설명을 찾는다.
- [x] Rust CLI/서비스와 웹·모바일 TypeScript 실행 경로를 구분해 문서를 갱신한다.
- [x] 변경 문서의 상호 모순과 diff 형식을 확인하고 작업 기록을 완료한다.

- 구현 기준은 `backend/rust/native`, `frontend/desktop`, `backend/javascript/models/pipeline`, `docs/analysis/backend-contract-audit.md`로 삼았다. 제품 코드와 실행 계약은 수정하지 않았다.
- README의 CLI 빌드 의존성에서 제거된 libarchive를 삭제하고, FFmpeg 외부 실행 파일 요구도 정적 라이브러리 사용으로 바로잡았다. 상세 아키텍처·프레임 처리·Wasm ABI 문서의 구형 Node/FFmpeg Wasm 설명을 현재 Rust CLI/서비스와 브라우저 경로로 정리했다.
- 문서 변경 범위에 `git diff --check`가 통과했다. 기존 사용자 변경 파일은 그대로 두었으며 빌드·테스트는 실행하지 않았다.
