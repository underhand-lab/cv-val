# CV-Val v0.1.2-alpha

명령줄 도구(CLI)로 분석 결과를 다시 읽을 수 있고, AI 에이전트가 CLI를 쓰기 쉬워졌습니다.

## 주요 변경 사항

- CLI의 `inspect`, `validate`, `export`가 `analyze`의 `.pipeline.json` 결과를 읽습니다. CSV로 내보낼 수 있습니다.
- CLI `--help`에 명령별 옵션, 기본값, 예시를 추가했습니다.
- [AI 에이전트용 CLI 안내](https://underhand-lab.github.io/cv-val/ai-agents/)를 추가하고 CLI 배포본에 `AGENTS.md`로 넣었습니다.
- 사용 설명서에 사용 화면을 추가했습니다.

## 설치

설치 파일에 코드 서명이 없어 운영체제의 보안 경고가 표시될 수 있습니다. 설치 방법은 [설치 안내](https://underhand-lab.github.io/cv-val/install/)를 보세요. macOS 앱과 CLI는 Apple Silicon용입니다. Android APK는 디버그 빌드입니다.

## 알려진 문제

- 사용 중 오류나 예기치 않은 종료가 발생할 수 있습니다.
- macOS 보안 정책에 따라 일부 플러그인(`.js`)을 불러오지 못할 수 있습니다.

Full Changelog: https://github.com/underhand-lab/cv-val/compare/v0.1.1-alpha...v0.1.2-alpha
