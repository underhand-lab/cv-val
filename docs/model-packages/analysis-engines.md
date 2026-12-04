# 분석 엔진 추가 가이드

새 엔진은 모델별 입력 전처리, 추론 호출, 결과 변환을 담당한다. 앱은 프레임 공급, 분석 진행·취소, 결과 저장과 표시를 제공한다. 설치할 모델 패키지는 앱에 등록된 어댑터 ID를 참조한다. [패키지 형식과 설치 방법](README.md)

## 엔진 연결

1. 사용할 가중치 버전, 배포 권한, 입력 텐서의 모양·순서·정규화, 출력 텐서 및 지원 플랫폼을 기록한다.
2. [`AnalysisEngine<Result>`](../../frontend/shared/apps/models/engine-contract.ts)를 구현한다. `initialize()`에서 세션을 만들고, `process(image)`는 입력 프레임 하나에 대응하는 결과를 반환하며, `dispose()`에서 세션과 모델 자원을 해제한다. 새 모델을 시험할 때도 프레임 소유권과 해제는 호출부에 둔다.
3. [결과 유형 매핑](../../frontend/shared/shared/models/contract.ts)과 [어댑터 팩토리](../../frontend/shared/apps/models/adapter.ts)에 같은 ID를 등록한다. 팩토리 타입은 등록한 유형과 실제 반환값을 대조한다. 새 자산 형식에서는 [설치 검증](../../frontend/shared/shared/models/validation.ts)도 확장한다. TF.js 가중치 조각은 팩토리가 받는 URL 변환기를 사용한다.
4. 가중치와 매니페스트를 ZIP으로 설치하고 모델 선택기에서 실행한다. 선택 가능한 기존 모델과 독립적으로 검증한 뒤 [기본 카탈로그](../../frontend/shared/apps/models/catalog.ts)에 반영한다. 플랫폼 지원과 기본 제공 정책은 별도 단계에서 검증한다.

## 유형별 계약

| 유형 | 엔진 결과 | 검증 |
| --- | --- | --- |
| **자세** | `landmarks3d`, `landmarks2dList[0]`, `visibilityScoreList[0]`. 관절 이름은 기존 3D 뷰·분석 도구의 키에 매핑하고, 화면 정규화 좌표와 3D 좌표의 축·단위를 명시한다. 미검출 프레임은 `{ landmarks3d: null, landmarks2dList: [null], visibilityScoreList: [null] }`을 반환한다. | 관절 좌우, 상하 방향과 좌표계를 확인한다. 검출 누락 프레임 및 각도·속도 모듈을 비교하고 `.cvp`를 저장·재열기한다. [MediaPipe 구현](../../frontend/shared/apps/features/pose/core/pose-detector/mediapipe.ts) |
| **공 궤적** | `{ bbox: [x, y, width, height], confidence, classId }` 후보의 배열. 좌표는 회전 적용 후 영상의 픽셀 좌표다. 미검출은 빈 배열로 반환한다. 후보 순서는 안정적으로 유지한다. 위치 필드 `x`, `y`, `width`, `height`도 제공하면 해당 필드를 직접 사용하는 데이터 조회에서 재사용할 수 있다. | 정답 프레임 좌표, 빈 후보, 후보 순서와 수동 선택을 확인한다. `.cvbl`을 저장·재열기한다. [TF.js YOLO 구현](../../frontend/shared/apps/features/track-ball/detector/yolo.ts) · [ONNX 어댑터](../../frontend/shared/apps/features/track-ball/detector/onnx.ts) |
| **배트 궤적** | `{ bbox, confidence, maskConfidenceMap }` 후보의 배열. 경계 상자를 입력 영상 좌표로 복원하고, 행이 먼저 오는 2차원 마스크가 영상 위에 올바르게 배치되도록 기존 검출기의 좌표 규칙을 맞춘다. 미검출은 빈 배열이다. | 작은 배트, 프레임 가장자리, 가림에서 마스크와 상자가 맞는지 확인한다. 후보 보정 후 `.cvbt`를 저장·재열기한다. [YOLO 배트 검출기](../../frontend/shared/apps/features/track-bat/detector/yolo.ts) · [배트 편집기](../../frontend/shared/apps/features/track-bat/editor-plugin/TrackBatEditorPlugin.tsx) |

현재 GUI 처리기는 시간순으로 프레임을 한 장씩 넘긴다. TrackNet처럼 여러 프레임을 한 번에 받는 모델은 엔진 인스턴스에 제한된 프레임 버퍼를 두고, 준비 구간의 결과와 출력이 어느 입력 프레임에 대응하는지 정의한다. 시간 기반 추론이나 가변 프레임 간격을 지원하려면 디코더의 타임스탬프를 분석 경계까지 전달해야 한다. 평균 FPS로 시간을 추정하면 정확한 타격 시점과 어긋날 수 있다. [프레임 처리 흐름](../analysis/frame-processing.md)

자세의 기존 `PoseData.addDataAt()`은 프레임 객체의 필드를 직접 읽는다. 신규 엔진에서 관절을 찾지 못했을 때 위의 빈 프레임 객체를 쓰면 프레임 인덱스를 유지할 수 있다. RTMPose3D처럼 관절 집합이 다르면 매핑할 수 없는 관절을 비워두고, 해당 관절에 의존하는 분석 도구를 함께 확인한다. [자세 데이터 계약](../../frontend/shared/apps/features/pose/core/pose-data.ts)

## 재사용할 코드

- **TensorFlow.js, ONNX Runtime Web, MediaPipe**는 현재 앱에 연결되어 있다. 같은 입력·출력 계약을 갖는 YOLO 계열에서만 기존 전·후처리를 공유한다. 입력 시퀀스나 출력 텐서가 다른 모델은 해당 계약에 맞춰 어댑터를 구현한다.
- **MediaBunny·WebCodecs** 프레임 공급과 **공용 벡터 연산**을 재사용할 수 있다. 카메라 보정·3D 복원은 후속 브랜치에서 카메라 좌표계와 깊이 후보를 별도로 정의한다. [디코더](../../frontend/shared/shared/service/video-to-img-list/media-bunny.ts) · [벡터 연산](../../frontend/shared/shared/lib/math/vector.ts)
- **가중치 설치 및 자산 조회**는 기존 매니페스트와 플랫폼 저장소 경로를 사용한다. 새 엔진은 디스크 경로를 직접 만들지 않고 전달받은 URL로 가중치를 읽는다. [자산 조회 경계](../../frontend/shared/apps/models/desktop.ts)

## 공통 검증

- `test-fixtures.local/batter.mov`로 프레임 수·순서, 회전 적용 후 좌표, 검출·미검출을 확인한다. 모델이 바뀌면 좌표와 후보의 정답 기준을 모델별로 정한다. 동일 가중치의 런타임 교체에는 보관된 TensorFlow.js 기준선을 활용한다.
- 초기화 실패 후 재시도, 분석 취소 후 재실행, 저장된 모델을 다시 열어 분석하는 흐름을 확인한다. 장시간 영상으로 버퍼와 추론 세션을 해제하는지도 확인한다.
- `npm run test:data`로 분석 데이터 직렬화를 확인하고, 엔진을 배포할 플랫폼의 앱 빌드와 실제 추론을 각각 확인한다.
