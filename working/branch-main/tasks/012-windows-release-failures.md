# Windows 배포 실패 원인 조사

## Goal

- Electron과 CLI Windows 배포 로그의 실패 지점을 확인한다.

## Plan

- [x] 네이티브 빌드 호출 경로를 추적한다.
- [x] Windows 프로세스 호출과 배포 설정을 대조한다.
- [x] 확인된 원인과 로그의 한계를 기록한다.

## Progress

- Electron은 `build-native.mjs`에서 `npm.cmd`를 셸 없이 `spawnSync`로 직접 실행해 Node.js의 Windows 배치 파일 실행 제한에 따라 `EINVAL`로 종료됐다.
- CLI는 ONNX Runtime 기본 경로에 접근하지 못해 준비된 환경을 넘겨 `build-native.mjs`를 호출했다. 자식 프로세스에서 MSYS2와 MSVC 환경 준비가 다시 실행됐고, `where.exe cl.exe` 검사에 실패해 Visual Studio 초기화 경로로 들어갔다.
- 초기화 경로는 `VsDevCmd.bat`를 찾은 뒤 `cmd.exe /d /s /c` 실행 결과에서 실패했다. 인용 규칙과 Windows 환경 변수 전달이 조사 지점이다. 특히 `Path`와 `PATH`가 같은 환경 객체에 존재하면 자식 프로세스에 전달할 값이 달라질 수 있다. 실제 환경 변수와 cmd 오류 출력은 제공된 로그에 없다.
- 두 로그 모두 Rust 컴파일과 패키징 전에 종료됐다. 제공 로그, 로컬 코드, Node.js 및 Microsoft 문서로 호출 경로를 교차 확인했다.

## Decisions

- 요청 범위를 원인 조사로 한정했다.

## Pending

- 없음.

## Issues

- 로컬 환경은 macOS이며 Windows CI에서 재현하지 않았다. 스크립트가 cmd의 실행 오류와 stderr를 표시하지 않아 CLI 초기화 실패의 세부 원인은 확정할 수 없다.

## Change Log

- 2026-12-07 — 원인 조사 완료
