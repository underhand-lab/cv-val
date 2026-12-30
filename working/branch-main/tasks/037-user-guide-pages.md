# 사용 설명서 추가와 앱 동시 배포

## Goal

- `docs/guide/`에 사용 설명서를 만들고 outpost로 빌드해 앱과 같은 GitHub Pages 사이트에 배포한다.

## Plan

- [x] outpost 워크플로와 기존 배포 구조 확인
- [x] 사용 설명서 작성
- [x] `deploy.yml`에 설명서 빌드와 통합 배포 추가
- [x] 설명서 로컬 빌드 확인

## Decisions

- outpost는 직접 배포하면 앱을 덮어쓰므로 `deploy: false`로 `site-preview`만 만들고 `deploy-web`에서 합친다.
- 사용자 요청으로 소개·설명서를 루트, 웹 앱을 `app/`에 둔다. 기존 앱 주소는 소개 페이지를 연다.
- 내부 문서가 게시되지 않게 `docs_dir`은 `docs/guide`로 한다.
- 배포는 새 버전 릴리스 때만 한다. beta 설명서는 볼 사람이 적어 사용자 결정으로 두지 않는다.

## Progress

- `v0.1.0-alpha`에 데스크톱 파일이 빠진 원인: artifact 안에서 `dist/desktop/` 폴더가 유지되는데 Release는 `release-files/` 바로 아래만 올렸다. 업로드 경로를 고치고 `fail_on_unmatched_files`를 켰다.
- 설명서를 12개 문서로 보강하고 첫 화면에 Windows·macOS 앱과 CLI 내려받기 버튼(`releases/latest/download/`)을 두었다. 로컬 빌드와 첫 화면 캡처를 확인했다.
- 릴리스할 때 `configure.yaml`의 `version`이 `package.json`과 다르면 `check-version`에서 실패한다.
- 사용자 요청으로 이전 버전 설명서를 보관한다. 빌드를 Release에 첨부하고 `versions/<태그>/`에 모은다. outpost의 판 보관은 `deploy: false`에서 동작하지 않아 쓰지 않는다.
- 배치를 바꾼 뒤 웹 빌드의 `/cv-val/app/` 경로와 설명서 빌드를 다시 확인했다.
- outpost `v2`로 로컬 빌드 성공(문서 7개). 워크플로 YAML 파싱 확인.

## Pending

- 실제 Actions 배포는 [배포 전 점검 목록](../../../pre-release.md)에 기록했다.

## Change Log

- 2026-12-30 — 작업 시작, 완료
- 2026-12-30 — `0.1.1-alpha`로 올리고 릴리스 노트를 갱신해 `main`에 반영
- 2026-12-30 — Android 빌드를 `build-android` job으로 분리하고 Release 생성 뒤에 Pages를 배포하도록 순서 변경. YAML과 단계 구성을 로컬에서 비교
- 2026-12-30 — `v0.1.1-alpha` 릴리스 성공. Release 파일, 설명서와 앱 주소, 내려받기 링크를 확인
- 2026-12-30 — 사용자 본인의 투구 영상으로 배포된 웹 앱에서 자세 분석을 실행해 화면을 캡처하고 README와 설명서에 추가. 배경 사람은 흐리게 처리, 원본 영상은 커밋하지 않음
