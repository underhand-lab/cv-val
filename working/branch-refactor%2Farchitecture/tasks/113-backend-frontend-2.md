### Backend / Frontend 디렉터리 재구성

- [x] Rust와 JavaScript backend 패키지를 `backend/`로 이동한다.
- [x] Frontend shared 패키지와 Desktop/Mobile/Web 코드를 `frontend/` 아래로 나눈다.
- [x] Capacitor 설정·iOS·Android 프로젝트와 플랫폼별 네비게이션을 Mobile로 이동한다.
- [x] 경로 설정과 문서를 갱신하고 영향받는 빌드를 확인한다.

- Rust는 `backend/rust/native`, JavaScript 파이프라인 및 CV-Val core/CLI는 `backend/javascript`로 이동했다. React 앱과 UI 패키지는 `frontend/shared`, Electron은 `frontend/desktop`, Capacitor 설정 및 네이티브 프로젝트는 `frontend/mobile`, WebNavigation은 `frontend/web`에 배치했다. 루트 `capacitor.config.ts`는 모바일 설정 파일을 re-export해 기존 Capacitor CLI 진입점을 유지한다.
- TypeScript, Vite, Electron Vite, 검증·빌드 스크립트와 상대 import를 새 경로로 갱신했다. `npm run build:web`, `npx electron-vite build --mode desktop`, Rust CLI `cargo check --release`가 통과했다. 최초 Cargo 검사에서 이동된 `Cargo.toml`의 lib 경로가 잘못 바뀐 것을 고친 뒤 통과했다.
- 패키징·배포는 실행하지 않았다. Android/iOS 생성 프로젝트를 포함한 Capacitor sync는 실행하지 않았다.
