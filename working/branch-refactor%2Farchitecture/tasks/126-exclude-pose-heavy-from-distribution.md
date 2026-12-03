# Pose Heavy 배포 산출물 제외

## Goal

- `mediapipe-pose-heavy` 원본은 저장소에 유지하고 웹/데스크톱/CLI 배포 산출물과 기본 제공 카탈로그에서 제외한다.

## Plan

- [x] 웹 및 Electron 패키지의 모델 자산 복사와 기본 모델 manifest 번들에서 Heavy 제외
- [x] CLI 배포 폴더 복사에서 Heavy 제외
- [x] CLI 패키지 검증 기대 개수를 실제 배포 목록에 맞춤
- [x] 변경 범위의 패키징 동작을 최소 검증하고 문서 갱신

## Progress

- 소스는 `public/external/models/v3/mediapipe-pose-heavy`에 있으며 삭제하지 않는다.
- Vite/Electron 빌드는 V3 모델 자산을 복사하고, `bundledModelManifests`는 모든 모델을 기본 카탈로그에 넣는다. CLI 패키징도 V3 디렉터리 전체를 복사한다.
- 웹 배포가 원격 모델 URL을 설정하면 모델 자산은 raw repository URL에서 제공하지만, 빌드된 앱의 번들 manifest가 사용 가능한 기본 모델을 결정한다. Heavy manifest를 빼서 앱에서 목록/설치를 막는다.
- Web production, Electron renderer, CLI package 산출물은 각각 V3 모델 디렉터리 12개를 포함하며 Heavy 디렉터리가 없다. Web/Electron 번들에서도 `mediapipe-pose-heavy` 기본 manifest 참조를 찾지 못했다.
- 원본 `public/external/models/v3/mediapipe-pose-heavy`는 그대로 유지된다.
- `npm run build:web`, `node scripts/build-cli.mjs`, `npm run package:cli`, `node scripts/verify-cli-package.mjs`, `npx electron-vite build --mode desktop`이 성공했다. CLI 패키지 검증은 12개 모델과 Pose/Ball 분석 성공을 확인했다.

## Decisions

- 개발 서버에서는 Heavy를 계속 볼 수 있게 하고 production build 산출물에서만 제외한다.
- 배포 artifact의 복사/카탈로그에서 제외하며 저장소 원본이나 작업 중인 모델 패키지는 삭제·변경하지 않는다.

## Pending

- 완료. Web/Electron/CLI 산출물에서 Heavy 자산과 제품 카탈로그 참조를 확인했다.

## Issues

- Web에 별도 `VITE_WEB_MODEL_BASE_URL`이 없을 때 GitHub Actions fallback은 저장소 raw URL을 사용한다. Heavy는 빌드된 제품의 모델 manifest/선택기에서 빠져 제품을 통해 요청되지 않지만, 공개 저장소의 원본 URL까지 비공개 처리되는 것은 아니다.

## Change Log

- 2026-12-03 — 배포 산출물에서만 Pose Heavy 제외 작업 시작.
- 2026-12-03 — Web/Electron/CLI 배포 산출물 및 기본 카탈로그에서 Heavy 제외; 원본 보존과 빌드 검증 완료.
