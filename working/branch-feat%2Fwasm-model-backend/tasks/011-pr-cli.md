## PR CLI 분석 테스트 빌드 누락 수정

- [x] 실패 로그와 CI 순서, ignore 및 픽스처 추적 여부를 확인한다.
- [x] `test:cli:analyze`가 CLI 빌드 후 분석 검증기를 실행하도록 수정한다.
- [x] PR CI에 MediaPipe Python 런타임을 고정 버전으로 설치한다.
- [x] 수정된 CLI 분석 테스트를 실행하고 결과를 기록한다.
- 확인 결과 `out/`은 의도된 빌드 산출물 ignore 대상이고, `scripts/fixtures/cli-video.webm`은 Git 추적 중이다. PR 워크플로가 빌드 없이 분석 검증기를 실행한 것이 실패 원인이다.
- 빌드를 테스트 명령에 연결해 재실행하자 검증기는 자세 추론까지 진행했고, 로컬 Python에 MediaPipe가 없는 점을 확인했다. CI에서 Python 3.11과 `requirements-cli-test.txt`를 설치하도록 구성한다. 모델 패키지 자산은 `public/external/models`에서 Git 추적 중이다.
- 임시 Python MediaPipe 환경을 지정한 `npm run test:cli:analyze`가 통과했다. CLI 빌드와 자세·공·배트·ONNX 분석 검증이 모두 완료됐다.
