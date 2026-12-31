# 배포 전 점검 목록

개발 중 발견한 2·3단계 항목을 브랜치 작업 기록과 별도로 모읍니다. 배포 전 확인하고 처리 여부를 갱신합니다.

## 2단계

- [ ] 설치 문서의 Windows·macOS 차단 해제 절차를 `v0.1.1-alpha` 설치 파일로 확인한다. 내려받기 버튼 4개의 링크는 확인했다. [작업 기록](working/branch-main/tasks/037-user-guide-pages.md)

- [ ] 배포된 웹 앱의 공·배트 분석이 실행되는지(자세 분석은 확인), 다음 릴리스에서 `versions/`에 이전 버전 설명서가 남는지 확인한다. `v0.1.1-alpha`의 설명서와 앱 화면 배포는 확인했다. [작업 기록](working/branch-main/tasks/037-user-guide-pages.md)

- [ ] 프론트 명령의 실제 저장 대화상자와 Windows·Linux 상대 경로, 모바일 파일 선택기를 확인한다. macOS Web·Electron 자동화는 임시 저장 대상과 실제 파일 왕복을 사용했다. [작업 기록](working/branch-feat%252Ffront-by-command/tasks/001-frontend-commands.md)

- [x] Desktop 영상 분석 중 모델 목록을 요청했을 때 `Analysis is already running` 오류가 발생하는 문제를 확인한다. CI 로그 대신 로컬에서 같은 오류를 재현해 고쳤다. [작업 기록](working/branch-fix%252Fimprove-12-25/tasks/014-plugin-preparation-failure.md)

- [ ] Electron GUI에서 호환 분석 파일 열기, 포함 영상 재생, 저장 대화상자, 취소 후 세션 정리를 확인한다. 캐시와 파일 왕복은 로컬 자동 검증에서 확인했다. [작업 기록](working/branch-docs%252Fdependency-docs/tasks/006-feature-plugin-module-plan.md)

- [ ] Electron의 모델 설치·영상 열기·분석 취소와 세션 종료 시 남는 임시 파일을 배포 전에 확인한다. 개발 단계에서는 해당 실패 경로를 검증하지 않았다.

- [ ] 범용 Wasm 매퍼가 기존 JS 실행기에서 거부하는 `frame` 입력을 허용할 가능성을 확인한다. 코드 검토에서 발견했으며 아직 재현하지 않았다. 관련 코드: [Rust 단계 실행기](backend/rust/native/src/generic_stage.rs), [JS 단계 실행기](backend/javascript/models/pipeline/runner.ts).

## 3단계

- [ ] 배포된 Windows 앱과 Android·iOS 실기기에서 새 CV-Val 아이콘 표시를 확인한다. [작업 기록](working/branch-main/tasks/044-project-icon.md)

- [ ] `verify-wasm-backend.mjs`의 v2 설치용 테스트 데이터를 현행 v3 설치 계약에 맞춘다. CLI와 Chrome의 대표 v3 분석은 통과했다. [작업 기록](working/branch-docs%252Fdependency-docs/tasks/017-project-structure-plan.md)

- [ ] 웹 분석에서 모델 전송 중 취소가 일반 오류와 함께 표시되는 경로를 확인한다. 분석은 중단되며 다시 시작할 수 있다. [작업 기록](working/branch-feat%252Fpolo-ui-system/tasks/005-polo-glass-controls.md)

- [ ] Electron 개발 실행 시 `node:sqlite`의 실험 기능 경고를 확인한다. 모델 설치·영상 열기·분석은 정상 실행됐다.

- [ ] macOS Rust 빌드의 QTKit 아키텍처 경고와 `rust-objcopy`의 `libLLVM` 누락 경고를 정리한다. 기존 빌드와 CLI 실행은 성공했다.

- [ ] 실제 앱에서 패널 분할선을 드래그할 때 긴 탭 제목이 한 줄을 유지하고 탭 목록을 가로로 스크롤할 수 있는지 확인한다. macOS Chrome 재현 HTML에서는 두 동작을 검증했다. [작업 기록](working/branch-docs%252Fdependency-docs/tasks/024-panel-tab-nowrap.md)

- [ ] 실제 앱에서 탭 목록 우하단이 추가 버튼 앞에서 바깥쪽으로 펼쳐져 패널 본문에 이어지고 버튼 왼쪽 패딩이 제거되고 오른쪽 패딩은 기본값인지 확인한다. Chrome 재현 화면에서 곡선 방향, 스크롤, 버튼 영역을 확인했다. [곡선 작업 기록](working/branch-docs%252Fdependency-docs/tasks/028-tab-bottom-curve-direction.md) · [패딩 작업 기록](working/branch-docs%252Fdependency-docs/tasks/029-add-button-padding-side.md)

- [ ] 실제 앱에서 활성 탭을 왼쪽 스크롤 경계까지 이동해 연결 곡선이 점차 줄어들어 직선이 되는지 확인한다. Chrome 재현에서는 반경 변화와 직선 연결을 확인했다. [작업 기록](working/branch-docs%252Fdependency-docs/tasks/030-panel-tab-left-join.md)

## 배포 전 품질·성능 확인

- [ ] iOS Safari와 Android Chrome 실기기에서 패널 탭을 스와이프해 가로 스크롤하고, 길게 눌러 탭을 이동할 수 있는지 확인한다. [작업 기록](working/branch-fix%252Fmobile-scroll-issue/tasks/001-mobile-tab-scroll.md)

- [ ] 후속 GitHub Actions 로그에서 Ubuntu 24.04 x64의 CLI 검사를 지나 Electron 검사가 실행된 것을 확인했다. Xvfb에서 Rust service 내부 CPU 재시도와 Desktop smoke test 통과를 확인하고, Ubuntu 26.04에서 첫 ball 분석 워커를 종료시킨 SIGILL의 위치와 원인을 확인한다. [작업 기록](working/branch-docs%252Fdependency-docs/tasks/031-verify-pr-smoke-test.md)

- [ ] Apple A18 Pro WebGPU에서 YOLO11L 및 YOLO11n의 추론 시 저장 버퍼 11개가 장치 제한 10개를 초과하는 문제를 확인한다. ONNX Runtime 초기화는 성공하며 현재 WebGL도 `int64` 미지원으로 CPU WASM에 폴백한다.
- [ ] 기본 모델 13종과 실제 경기 영상의 정확도를 확인한다. 개발 단계에서 사용한 대표 공·자세 모델의 실행 통과를 전수 정확도 근거로 간주하지 않는다.
- [ ] 배포 대상 OS·아키텍처의 ONNX Runtime 번들에서 GPU EP 파일 포함과 실제 노드 할당을 확인한다. 현재 macOS arm64 CoreML 대표 추론은 성공했으며, Windows DirectML·Linux x64 CUDA 번들과 GPU 없는 실제 장치의 CPU 폴백은 확인하지 않았다.
- [ ] macOS 기본 임시 디렉터리에서 CoreML 세션 생성이 실패하는 조건을 재현하고 원인을 확인한다. 임시 경로를 별도 지정하면 CoreML 추론은 성공하며 실패 시 Rust 세션은 CPU로 폴백한다.
- [ ] 대상 환경에서 GPU 가속과 CPU 폴백을 비교하고 FPS·메모리·디코딩·모델 준비·첫 결과 시간을 측정한다. 개발 단계에서는 GPU/CPU 성능 비교를 수행하지 않았다.

- [ ] Linux x64에서 Vulkan 어댑터가 없는 환경의 기본 CLI ball 분석 및 CPU 재시도를 확인한다. Windows에서 GPU 초기화 비정상 종료의 CPU 재시도도 확인한다. [작업 기록](working/branch-refactor%252Farchitecture/tasks/137-rust-cli-gpu-fallback-plan.md)
- [ ] ONNX로 전환한 자세 분석을 Windows·Linux에서 확인한다. [작업 기록](working/branch-fix%252Fimprove-12-25/tasks/010-pose-onnx-engine.md)
- [ ] `engine.onnx`가 없는 외부 설치 Pose Heavy 패키지는 1080x1920 영상에서 Wasm 실행량 제한으로 실패한다. [작업 기록](working/branch-fix%252Fimprove-12-25/tasks/010-pose-onnx-engine.md)
- [ ] 모바일 앱이 사용하지 않는 Pose Lite의 ONNX 파일(약 9MB)을 번들에서 제외할지 정한다. [작업 기록](working/branch-fix%252Fimprove-12-25/tasks/010-pose-onnx-engine.md)
- [ ] ONNX 장치를 처음 비교하는 동안(최대 약 10초) 취소가 늦게 반영되는 문제를 확인한다. [작업 기록](working/branch-fix%252Fimprove-12-25/tasks/007-device-selection.md)
- [ ] Windows·Linux에서 ONNX 장치 자동 선택의 속도와 좌표 차이를 확인한다. [작업 기록](working/branch-fix%252Fimprove-12-25/tasks/007-device-selection.md)
- [x] 1080p 60fps 재생에서 한 프레임 시간 안에 받지 못한 프레임이 표시되지 않아 끊기는 문제를 확인한다. [작업 기록](working/branch-fix%252Fimprove-12-25/tasks/013-smooth-playback.md)
- [ ] 1080p 60fps 재생을 Windows·Linux에서 확인하고, 4K 영상 재생 중 메모리 사용량을 확인한다. [작업 기록](working/branch-fix%252Fimprove-12-25/tasks/013-smooth-playback.md)
- [x] 캐시 한도(8GiB)를 넘는 영상을 데스크톱에서 끝까지 재생할 수 있는지 확인한다. [작업 기록](working/branch-fix%252Fimprove-12-25/tasks/015-long-video-analysis-plan.md)
- [ ] 캐시 한도를 넘는 영상의 재생·분석과 임시 원본 정리를 Windows·Linux에서 확인하고, 4K 영상의 메모리와 속도를 확인한다. [작업 기록](working/branch-fix%252Fimprove-12-25/tasks/015-long-video-analysis-plan.md)
- [ ] 최소·권장 사양에 가까운 Windows PC와 Mac에서 재생·분석 속도와 메모리를 측정해 README의 잠정 사양을 확정한다. [작업 기록](working/branch-fix%252Fimprove-12-25/tasks/016-provisional-requirements.md)
- [ ] `Measure performance` 작업을 GitHub Actions에서 실행해 Windows·macOS의 분석 시간과 메모리를 확인한다. [작업 기록](working/branch-fix%252Fimprove-12-25/tasks/017-measure-performance-workflow.md)
- [ ] 자세 분석 결과가 128MB 한도(60fps 약 8분)를 넘는 영상의 처리 방법을 정한다. [작업 기록](working/branch-fix%252Fimprove-12-25/tasks/015-long-video-analysis-plan.md)
- [ ] 저장 전 구간 재생과 창을 닫은 뒤 임시 파일 정리를 Windows·Linux에서 확인한다. [작업 기록](working/branch-fix%252Fimprove-12-25/tasks/012-playback-frame-buffer-plan.md)
- [x] 이전 폴더 구조의 경로를 참조해 실패하는 Rust 테스트 `binary_stage`, `onnx`, `manifest`를 고친다. [작업 기록](working/branch-fix%252Fimprove-12-25/tasks/011-stale-rust-test-paths.md)

- [ ] Windows와 Linux에서 프레임 디렉터리 게시·잠금 회수·프로세스 취소 시 정리와 Electron 재시작 후 캐시 재사용을 확인한다. Safari와 모바일 WebView의 OPFS 지원 및 메모리 경로 전환도 확인한다. macOS와 Chrome 로컬 결과는 [구현 작업 기록](working/branch-feat%252Fdecoding-improve/tasks/007-cli-frame-directory-implementation.md)에 있다.

- [ ] Windows·Linux Electron에서 Polo의 가변 프레임률 영상 탐색과 시간 표시를 확인한다. macOS Electron의 가변 프레임 타임스탬프 조회는 통과했다. [작업 기록](working/branch-feat%252Fpolo-ui-system/tasks/001-polo-ui-plan.md)

- [ ] 모바일 터치 드래그 및 Windows·Linux 브라우저에서 패널 탭 재정렬을 확인한다. macOS Chrome의 마우스 드래그 검증은 통과했다. [작업 기록](working/branch-feat%252Fpanel-tab-improve/tasks/001-reorder-panel-tabs.md)

- [ ] 실제 영상에서 타임라인 쐐기의 호버 확대, 마우스·키보드 탐색과 겹치는 쐐기 조작을 확인하고, 공 첫 등장·재등장·방향 전환 감지 기준을 조정한다. 개발 단계에서는 묶음 WASM과 합성 프레임, 파일 왕복, 타임라인 렌더링을 검증했다. [작업 기록](working/branch-feat%252Fwedge/tasks/001-event-wedges.md)

- [ ] 구조 개선 이후 Linux PR의 Electron 실행 검사, Mobile 기기에서의 Capacitor 동기화·실행, macOS·Windows 배포 설치 파일과 업로드 경로를 확인한다. 로컬에서는 Web·Mobile 번들, macOS Electron 실행과 앱 디렉터리 패키징을 검증했다. [작업 기록](working/branch-docs%252Fdependency-docs/tasks/020-project-structure-followup-plan.md)

- [ ] 브라우저, Electron 및 모바일 WebView에서 활성 탭과 패널 본문의 연결 곡선, 레이아웃 버튼 스타일, 추가 버튼 위치를 확인한다. 웹 번들의 패널 소스와 스타일 포함은 검증했다. [작업 기록](working/branch-docs%252Fdependency-docs/tasks/022-panel-design-restore.md)

- [ ] Windows 배포에서 `npm run package:electron`과 `npm run dist:cli`가 완료되는지 확인한다. Windows npm 호출 및 MSVC 경로는 모의 검증했고, macOS arm64 Electron 빌드와 CLI 패키징은 성공했다. [작업 기록](working/branch-main/tasks/013-windows-release-fixes.md)

- [ ] OS별 통합 배포 job에서 Windows, macOS x64, macOS arm64 산출물 생성과 CLI 검증이 모두 성공하는지 확인한다. 로컬 macOS arm64에서 공통 native 산출물 기반 Electron 번들과 CLI 패키지 분석은 통과했다. [작업 기록](working/branch-main/tasks/014-unified-os-builds.md)

- [ ] GitHub Actions의 Android debug APK 빌드와 태그 릴리스 첨부를 확인한다. 로컬 환경에 Android SDK가 없어 Gradle 빌드를 수행하지 못했다. [작업 기록](working/branch-main/tasks/015-android-release-build.md)

- [ ] Windows 배포에서 MSVC·SDK 사전 검사와 FFmpeg 네이티브 빌드가 통과하는지 확인한다. [작업 기록](working/branch-main/tasks/026-windows-deploy-msvc.md)
- [ ] Windows Actions에서 MSVC 링커 경로 검사와 FFmpeg 빌드 통과를 확인한다. [작업 기록](working/branch-main/tasks/027-fix-windows-linker-check.md)

- [ ] Windows Actions에서 FFmpeg 헤더 설치가 완료되는지와 네이티브 빌드 실패 시 상세 로그 출력 및 아티팩트 업로드를 확인한다. [작업 기록](working/branch-main/tasks/031-windows-ffmpeg-install-diagnostics.md)

- [ ] Windows Actions에서 모델 자산 줄바꿈 변환 방지 적용 후 패키지 CLI의 ball·pose 분석 검증이 통과하는지 확인한다. [작업 기록](working/branch-main/tasks/033-preserve-v3-model-asset-bytes.md)

- [ ] GitHub Actions에서 Windows·macOS arm64·Android 매트릭스가 각 플랫폼 산출물을 업로드하고 태그 릴리스가 모두 첨부하는지 확인한다. [작업 기록](working/branch-main/tasks/034-unify-platform-build-matrix.md)

- [ ] 태그 릴리스에서 해당 태그의 `docs/release-note/latest.md`가 본문으로 게시되는지 확인한다. [작업 기록](working/branch-main/tasks/036-checkout-release-notes.md)

- [x] 분석 플러그인 하나가 실패할 때 함께 실행한 다른 플러그인 결과까지 버려지는 동작을 계약에 맞게 고친다. 네이티브와 브라우저 Worker 모두 해당한다. [작업 기록](working/branch-fix%252Fimprove-12-25/tasks/019-plugin-failure-isolation.md)

- [x] v3 배트 분석 결과에서 내장 배트 궤적 오버레이가 표시되도록 고친다. [작업 기록](working/branch-fix%252Fimprove-12-25/tasks/022-bat-box-trail.md)

- [ ] 모바일 실기기(iOS)에서 명령어 입력창 포커스 시 화면이 확대되지 않는지 확인 ([작업 040](working/branch-main/tasks/040-command-input-font-size.md))

- [ ] 모바일 실기기(iOS)에서 접힌 명령어 창을 눌렀을 때 펼쳐지며 키보드가 뜨고, 바깥을 누르면 접히는지 확인 ([작업 042](working/branch-main/tasks/042-header-collapsible-search.md))
