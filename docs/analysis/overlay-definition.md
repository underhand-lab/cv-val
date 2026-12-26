# 외부 오버레이 정의 초안

앱을 다시 빌드하지 않고 영상 오버레이를 추가하기 위한 JSON 형식을 제안한다. **아직 구현하지 않은 초안**이며, 현재 앱은 [OverlayRegistry.ts](../../assets/modules/OverlayRegistry.ts)에 등록한 내장 오버레이만 사용한다. 형식 검사용 스키마는 [overlay-definition.schema.json](overlay-definition.schema.json)에 있다.

## 역할

- 분석 플러그인은 값을 계산하고 화면 표현을 알지 못한다.
- 오버레이 정의는 어떤 결과를 어떤 도형으로 그릴지 선언한다. 코드나 수식을 포함하지 않는다.
- 영상 모듈의 공통 렌더러가 정의를 읽어 그린다. 새로운 계산이 필요하면 분석 플러그인을 추가한다.

## 예제: 지면반력

```json
{
  "schemaVersion": 1,
  "id": "grf-arrows",
  "version": "1.0.0",
  "label": "지면반력",
  "requires": {
    "targets": { "pose": ["pose.joints.v2"] },
    "plugins": { "pose-grf": ["cvval.analysis-series.v1"] }
  },
  "shapes": [
    {
      "type": "vector",
      "id": "left",
      "label": "왼발",
      "origin": { "target": "pose", "joint": "L_ANKLE" },
      "toward": { "target": "pose", "joint": "L_KNEE" },
      "magnitude": { "plugin": "pose-grf", "key": "Left_GRF_N" },
      "scale": 1,
      "originRadius": 5,
      "width": 5,
      "color": "#ff0000cc"
    },
    {
      "type": "vector",
      "id": "right",
      "label": "오른발",
      "origin": { "target": "pose", "joint": "R_ANKLE" },
      "toward": { "target": "pose", "joint": "R_KNEE" },
      "magnitude": { "plugin": "pose-grf", "key": "Right_GRF_N" },
      "scale": 1,
      "originRadius": 5,
      "width": 5,
      "color": "#00ff00cc"
    }
  ]
}
```

## 요구 결과

`requires`는 필요한 1차 분석 대상과 2차 분석 플러그인을 ID별 허용 스키마 목록으로 선언한다. 대상은 `PipelineResult.targets`의 스키마 ID와, 플러그인은 결과 객체의 `schemaId`와 비교한다.

- 도형이 참조하는 대상과 플러그인은 모두 `requires`에 있어야 한다.
- 결과가 없으면 내장 오버레이와 같은 안내와 플러그인 실행 버튼을 표시한다.
- 스키마가 허용 목록에 없으면 그리지 않고 호환되지 않는다고 안내한다.

## 참조

참조는 문자열 경로가 아니라 객체로 쓴다. ID나 값 이름에 구분 문자가 들어가도 해석이 달라지지 않게 하기 위해서다.

| 참조 | 형식 | 의미 |
| --- | --- | --- |
| 관절 위치 | `{ "target": "pose", "joint": "L_ANKLE" }` | 해당 관절의 영상 좌표 |
| 상자 위치 | `{ "target": "ball", "box": "center" }` | 현재 선택된 후보 상자의 중심 또는 꼭짓점 |
| 값 | `{ "plugin": "pose-grf", "key": "Left_GRF_N" }` | 플러그인 결과 `values`의 현재 프레임 값 |

- 위치는 원본 영상의 픽셀 좌표로 변환해 사용한다.
- 값은 배열 위치가 아니라 결과의 `frames[].frameIndex`로 현재 프레임과 맞춘다.
- 참조한 위치나 값이 없거나 `null` 또는 유한하지 않은 수이면 그 프레임에서 해당 도형만 건너뛴다.

## 도형

모든 도형은 정의 안에서 고유한 `id`를 가지며 `label`과 `color`(`#RRGGBB` 또는 `#RRGGBBAA`)를 지정할 수 있다. 배열 순서대로 그린다. 크기 단위는 원본 영상 픽셀이다.

| `type` | 필수 항목 | 선택 항목 | 동작 |
| --- | --- | --- | --- |
| `point` | `at` | `radius` | 채운 원 |
| `line` | `points` (2~32개) | `width` | 점을 차례로 잇는 선. 하나라도 없으면 그리지 않는다. |
| `vector` | `origin`, `toward`, `magnitude` | `scale`, `originRadius`, `width` | `origin`에서 `toward` 방향으로 `magnitude × scale` 픽셀 길이의 화살표. 값이 0 이하이거나 두 위치가 같으면 화살표를 그리지 않는다. |
| `rect` | `target` | `width` | 현재 선택된 후보 상자의 테두리 |
| `text` | `at`, `value` | `digits`, `suffix`, `size` | 값을 표시하는 글자 |

`vector.toward`는 방향만 정하고 길이에는 영향을 주지 않는다. `scale`은 값 1단위당 픽셀 수다.

## 사용자 설정

공통 렌더러가 정의에서 설정 화면을 만든다. 값은 지금처럼 영상 패널마다 저장한다.

- 오버레이 전체 표시 여부
- 도형별 표시 여부와 색상
- `vector`의 `scale`

## 설치와 검증

- 오버레이 하나를 UTF-8 `.json` 파일 하나로 배포한다.
- 설치할 때 스키마를 확인하고, 스키마로 표현할 수 없는 도형 ID 중복과 `requires`에 없는 참조도 거부한다.
- 파일은 64 KiB, 도형은 64개로 제한한다.
- 외부 URL, 코드, 수식은 허용하지 않는다.
- 내장 오버레이와 같은 ID는 거부한다. 설치된 외부 오버레이와 ID가 같으면 확인을 받고 교체한다.
- 설치한 오버레이는 설정의 오버레이 관리에 내장 오버레이와 함께 표시한다.

## 구현 전에 정할 항목

- **저장 위치:** 웹과 데스크톱이 같은 브라우저 저장소를 쓸지, 데스크톱은 플러그인처럼 앱 데이터 폴더에 둘지 정한다.
- **플러그인과 함께 배포:** 플러그인 ZIP에 권장 오버레이를 넣을 수 있게 할지 정한다. 허용하더라도 엔진은 내용을 해석하지 않고 전달만 한다.
- **다국어 이름:** `label`을 문자열로 유지할지 언어별 객체도 허용할지 정한다.
- **이전 프레임 궤적:** 공 궤적처럼 여러 프레임을 잇는 도형은 초안에 없다. 필요하면 별도 도형으로 추가한다.
- **지면반력 전환:** 위 예제와 내장 지면반력의 출력을 비교한 뒤 교체 여부를 정한다. 원본 분석 결과가 없는 예전 파일은 이 형식으로 그릴 수 없으므로 내장 구현이 필요하다.
