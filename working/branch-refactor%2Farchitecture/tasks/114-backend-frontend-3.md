### 프로젝트 구조를 Backend / Frontend 플랫폼으로 문서화

- [x] Backend Rust 및 JavaScript/TypeScript 실행 책임과 실제 경로를 정리한다.
- [x] Frontend Desktop, Mobile, Web 책임을 분리하고 Capacitor 정보를 Mobile에 모은다.
- [x] README와 아키텍처 문서를 같은 분류로 정리한다.

- `ARCHITECTURE.md`에 Backend 언어별 소유 경로, Frontend 플랫폼별 실행·브리지 경로와 Mobile의 Capacitor/iOS/Android 구성을 정리했다. `README.md`의 기술 스택과 저장소 구조도 같은 분류로 갱신했다.
- 물리적 소스·네이티브 프로젝트 이동은 하지 않았다. 공유 코드와 Capacitor 플랫폼 경로를 유지하는 논리적 아키텍처 문서화다. 문서 변경만 있어 빌드·테스트는 실행하지 않았다.
