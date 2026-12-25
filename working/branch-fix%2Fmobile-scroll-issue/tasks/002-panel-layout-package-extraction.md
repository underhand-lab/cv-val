# panel-layout 독립 저장소 및 GitHub Packages 배포

## Goal

- 패널 소스를 독립 저장소에서 관리하고 버전별 npm 배포 파일로 사용한다.

## Plan

- [x] 패널 소스와 자산을 추출하고 독립 프로젝트의 빌드 의존성을 명시했다.
- [x] JS·CSS·타입 선언 빌드 및 배포 워크플로를 구성했다.
- [x] 별도 소비 프로젝트에서 패키지를 설치하고 모바일 탭 스크롤을 확인했다.
- [x] CV-Val의 패키지 및 스타일 import와 lockfile을 갱신하고 기존 소스를 제거했다.

## Progress

- [underhand-lab/panel-layout](https://github.com/underhand-lab/panel-layout) 저장소를 공개로 전환했다.
- `0.1.0` 배포 번들의 JSX 런타임 오류를 수정한 뒤 `@underhand-lab/panel-layout@0.1.1`의 GitHub Packages 게시 성공을 확인했다.
- [v0.1.1 공개 릴리스](https://github.com/underhand-lab/panel-layout/releases/tag/v0.1.1)에 npm 배포 파일을 게시했다. 이후 버전 태그의 배포 워크플로에서 GitHub Packages와 릴리스 파일을 함께 게시한다.
- CV-Val에서 공개 릴리스 파일 설치, 경계 lint, 타입 검사와 웹 빌드를 확인했다. 설치된 패키지는 Chrome 모바일 에뮬레이션에서 탭 스와이프로 378px 이동했다.

## Decisions

- CV-Val의 공개 저장소에서 인증 토큰 없이 빌드할 수 있도록 버전이 고정된 GitHub Release 파일을 사용한다.
- 독립 패키지는 기존 CSS 진입점, React peer dependency, 호스트의 저장 및 모바일 드래그 초기화 책임을 유지한다.

## Pending

- 없음

## Issues

- 모바일 실기기 검증은 [배포 전 점검 목록](../../../pre-release.md)에 기록했다.

## Change Log

- 2026-12-16 — 분리 가능 여부 검토, 독립 저장소 및 배포 구성, CV-Val 패키지 전환
