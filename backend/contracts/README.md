# 공용 분석 계약

웹 워커와 네이티브 코어는 v3 매니페스트와 분석 결과를 사용한다. `fixtures/ball-manifest.json`과 `fixtures/ball-result.json`은 현재 기본 공 모델과 실제 분석 결과의 계약 비교 자료다.

클라이언트는 영상 세션 열기·상태·프레임 조회·닫기와 모델 목록·설치·교체·제거를 요청한다. 분석 요청에는 영상 세션과 모델 ID가 필요하다. 분석은 순차 진행 수를 전달하고 취소할 수 있다. 성공 결과는 각 프레임의 표시 시각과 대상 관측을 담는다. 실패와 취소는 성공 결과를 게시하지 않는다.

프레임의 `frameIndex`는 0부터 연속되고 `timestampUs`는 첫 프레임 기준의 음수가 아닌 정수 마이크로초다. 시각이 같은 프레임도 순서를 보존한다. 결과에는 패키지 ID와 버전, 대상별 스키마 정의와 SHA-256이 포함된다. `detected`는 관측이 하나 이상이며 `not_detected`와 `unprocessed`는 빈 목록이다.

Electron main과 preload의 영상·분석 IPC는 `frontend/desktop/electron/video-ipc.ts`에 정의한다. Electron main과 Node 워커의 메시지는 `backend/javascript/packages/cv-val/cli/desktop-contract.ts`에 정의한다. 웹 GUI의 현재 기준은 `frontend/shared/shared/video-core.ts`다. 전송 방식은 구현별로 달라도 관측, 진행 및 오류 의미는 같아야 한다.

`npm run test:contracts`는 `fixtures/ball-cases.json`에 따라 원본과 변형 입력을 JS와 Rust에서 각각 검증한다.
