# CV-Val v0.1.1-alpha

사용 설명서를 새로 열고, 긴 영상 처리와 재생 성능, 영상 오버레이 기능을 개선했습니다.

## 주요 변경 사항

- [사용 설명서](https://underhand-lab.github.io/cv-val/)를 추가했습니다. 웹 앱 주소는 <https://underhand-lab.github.io/cv-val/app/> 로 바뀌었습니다.
- 영상 디코딩을 병렬화하고 1080p 60fps 재생 끊김을 고쳤습니다.
- 데스크톱 앱에서 긴 영상을 재생하고 분석할 수 있습니다.
- 데스크톱 자세 분석을 ONNX 실행으로 바꾸고 실행 장치를 자동으로 고릅니다.
- 영상 오버레이를 관리하고 JSON 정의로 외부 오버레이를 등록할 수 있습니다.
- 배트 윤곽선과 궤적을 표시합니다.
- 플러그인 하나가 실패해도 다른 플러그인의 결과를 유지합니다.
- 모바일 화면의 스크롤 문제를 고쳤습니다.

## 설치

설치 파일에 코드 서명이 없어 운영체제의 보안 경고가 표시될 수 있습니다. 설치 방법은 [설치 안내](https://underhand-lab.github.io/cv-val/install/)를 보세요. macOS 앱과 CLI는 Apple Silicon용입니다. Android APK는 디버그 빌드입니다.

## 알려진 문제

- 사용 중 오류나 예기치 않은 종료가 발생할 수 있습니다.
- macOS 보안 정책에 따라 일부 플러그인(`.js`)을 불러오지 못할 수 있습니다.

Full Changelog: https://github.com/underhand-lab/cv-val/compare/v0.1.0-alpha...v0.1.1-alpha
