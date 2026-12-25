# Wasm 모델 패키지 v2와 실행 규격 v1

v3의 ONNX 단계와 Wasm 매퍼는 [파이프라인 제작 규격](../video-analysis-architecture.md#5-분석-패키지)을 참고한다.

이 문서는 v3 `wasm-backend` 단계가 패키지 내부에서 사용하는 Wasm ABI 및 역사적 v2 규격을 설명한다. 앱과 CLI는 외부 모델 설치에 [v3 패키지](README.md)를 사용한다. Android는 후순위 지원 대상이다.

## ZIP 구성

ZIP 루트에 `manifest.json`과 `assets/`를 둔다. 모델 런타임과 전처리·후처리 어댑터 코드는 `assets/backend.wasm` 하나에 컴파일한다. 매니페스트의 `model`은 모델 주 파일이며 `config`는 선택적 설정 파일이다. 추가 가중치나 자산은 `files`에 선언한다. 자세·공·배트 유형은 `resultType`으로 선택한다.

매니페스트는 [v2 JSON Schema](wasm-manifest.schema.json)를 따른다. ZIP 경로·파일 크기·압축과 해시 검사에는 기존 v1 패키지 제약을 적용한다. `files`의 경로는 중복될 수 없으며 `backend.path`, `model`, `config`는 서로 다른 경로여야 하고 각각 `files`에 있어야 한다. ZIP의 파일 집합은 `manifest.json`과 선언된 파일의 집합에 정확히 일치해야 한다. 스키마 밖의 경로 관계와 SHA-256은 설치기가 따로 검사한다. 기존 v1 패키지는 기존 매니페스트와 어댑터 경로를 사용한다.

컴파일한 백엔드와 모델을 `./my-model/assets/`에 넣고 저장소 루트에서 아래 명령을 실행한다. [매니페스트 생성 스크립트](examples/make-wasm-manifest.mjs)는 v2 매니페스트에 파일 크기와 해시를 기록한다. 새 ZIP 경로를 사용한다.

```sh
node docs/model-packages/examples/make-wasm-manifest.mjs ./my-model custom-ball ball assets/model.onnx > ./my-model/manifest.json
(cd ./my-model && zip -q -r ../custom-ball.zip manifest.json assets -D)
```

프로젝트는 데스크톱·웹·모바일에 같은 ZIP을 전달하며, 디코더와 실행 워커는 호스트가 제공한다.

## CLI와 웹 실행 예제

예제는 RGB 세 채널에 가중치를 적용해 좌상단 픽셀의 빨간 마커를 찾아 1×1 후보를 반환하는 소형 모델이다. 일반 영상의 공 위치를 추적하는 모델로 사용하지 않는다.

```sh
node docs/model-packages/examples/make-red-marker-model.mjs ./red-marker
node docs/model-packages/examples/make-wasm-manifest.mjs ./red-marker red-marker ball assets/model.bin > ./red-marker/manifest.json
(cd ./red-marker && zip -q -r ../red-marker.zip manifest.json assets -D)
npm run cli -- models --add-model ./red-marker.zip --json
npm run cli -- analyze --input ./video.mp4 --target ball --model red-marker --json
```

독립 CLI와 Electron 서비스는 실행 파일에 정적으로 연결된 FFmpeg 라이브러리로 디코딩하며, 시스템 `ffmpeg`·`ffprobe` 실행 파일을 요구하지 않는다. CLI는 디코딩 타임스탬프를 결과에 전달한다. 웹에서는 모델 관리에서 같은 ZIP을 가져온 뒤 공 분석의 모델 선택기에서 고른다. 픽셀 단위 백엔드 비교에서는 양쪽에 같은 픽셀과 타임스탬프를 제공한다.

## 모듈과 메모리

Wasm 모듈은 CPU, wasm32, 단일 비공유 메모리 기준으로 빌드한다. DOM, WebGL, WASI와 스레드는 사용하지 않는다. 시작 함수는 허용하지 않는다. 호스트가 아래 자산 함수만 제공하며 나머지 런타임 구현은 모듈에 포함한다. 포인터는 선형 메모리의 바이트 오프셋이다. 모든 정수 매개변수와 반환값은 Wasm `i32`이고 타임스탬프만 `f64`이다.

모듈은 선형 메모리 최댓값을 선언해야 하며 512 MiB를 넘을 수 없다. 호스트는 프레임당 최대 64 MiB를 받는다. 워커의 기본 호출 제한 시간은 초기화·프레임 처리·종료 각각 30초다. 호출 초과 또는 취소 시 워커를 종료한다.

| Export | 규격 |
| --- | --- |
| `memory` | 모듈이 정의하고 export하는 선형 메모리 |
| `cv_alloc(len) → ptr` | 호스트가 쓸 양수 길이 버퍼 할당. 실패는 0 |
| `cv_free(ptr, len)` | 위 할당을 같은 길이로 해제 |
| `cv_init(ptr, len) → status` | UTF-8 JSON으로 `model`, 선택적 `config`, `resultType`을 전달 |
| `cv_process(ptr, len, width, height, timestampMs) → status` | 한 프레임 추론 |
| `cv_output_ptr() → ptr`, `cv_output_len() → len` | 마지막 초기화·리셋·처리 호출의 결과 또는 오류 바이트 범위 |
| `cv_dispose()` | 성공·실패 여부와 관계없이 초기화를 시도한 인스턴스의 자원 정리 |

호스트는 입력 버퍼를 할당하고 호출 후 해제한다. 모듈은 호출 이후 입력 포인터를 보관하지 않는다. 출력은 모듈 소유이며 호스트가 복사한다. 출력의 수명은 다음 상태 변경 호출(cv_alloc, cv_free, cv_init, cv_reset, cv_process, cv_dispose) 전까지이므로 입력 해제보다 먼저 읽는다. 호스트는 메모리가 확장될 수 있는 호출 뒤에 새 메모리 뷰를 얻고, 포인터와 길이를 오버플로 없이 확인한다. 출력은 최대 16 MiB다.

모듈은 `cvval.asset_size(pathPtr, pathLen) → i32`와 `cvval.asset_read(pathPtr, pathLen, offset, destPtr, len) → i32`를 import할 수 있다. 이름은 매니페스트에 선언된 UTF-8 상대 경로다. 초기화와 처리 중에만 접근할 수 있다. 읽기는 지정 범위 전체를 복사하고 바이트 수를 반환한다. 경로 또는 범위가 잘못되면 -1을 반환한다. 파일 시스템과 네트워크 API는 제공하지 않는다.

## 분석 간 인스턴스 재사용

패키지 스키마는 v2, 실행 규격은 ABI v1을 유지한다. 매니페스트의 선택 속성 `backend.reuse`로 인스턴스의 재사용 방식을 선언한다.

| 선언 | 분석 경계에서 호스트가 허용하는 동작 |
| --- | --- |
| 생략 | 분석마다 새 인스턴스를 만들고 초기화한다. 검증 및 컴파일 결과는 재사용할 수 있다. |
| `"stateless"` | 같은 패키지 설치본의 초기화된 인스턴스를 재사용할 수 있다. 이전 입력, 해상도, 타임스탬프, 호출 횟수 또는 결과가 이후 영상의 결과에 영향을 주면 안 된다. 가중치나 결과에 영향을 주지 않는 내부 버퍼는 유지할 수 있다. |
| `"reset"` | 같은 설치본의 인스턴스를 재사용하기 전에 `cv_reset() → i32`를 호출한다. 이 선언에는 함수 export가 필요하다. |

호스트는 첫 분석 전에 `cv_init`을 실행한다. 재사용할 때는 이전 분석의 마지막 결과를 복사한 뒤 새 영상의 첫 `cv_process` 호출 전에 reset을 완료한다. reset은 모델·설정을 유지하면서 추적 상태, 이전 프레임 및 출력, 타임스탬프 기준을 초기 상태로 되돌린다. 새 영상의 첫 프레임은 다시 0 ms부터 시작한다. reset 호출 중에는 호스트 입력 버퍼가 없으며 자산 import를 사용할 수 없다.

reset 성공은 상태 0과 빈 출력이다. 상태 1은 아래의 오류 JSON 규격을 따른다. reset에서 실패·트랩·시간 초과가 발생하면 해당 인스턴스를 폐기한다. 처리의 오류·취소·시간 초과에도 같은 원칙을 적용한다. 인스턴스를 정리할 수 있으면 `cv_dispose`를 한 번 호출하고, 강제 종료된 워커의 인스턴스는 통째로 폐기한다.

호스트는 모델 ID, 버전, 패키지 내용 식별자 또는 설치 세대, ABI가 일치할 때만 인스턴스를 재사용할 수 있다. ID가 같은 패키지 교체는 이전 설치본의 재사용을 종료한다. 설치·로드 검증은 reset export의 존재와 함수 종류를 확인한다. reset 동작과 stateless 조건은 모델 제작자가 연속 분석 테스트로 검증해야 한다. Electron의 분석 워커와 브라우저 실행 세션은 유휴 Wasm 인스턴스를 최대 하나 유지한다. 패키지 선언 크기와 현재 선형 메모리의 합이 256 MiB를 넘으면 캐시하지 않는다. 독립 CLI 명령 사이에는 캐시가 유지되지 않는다. 기존 선언 없는 v2 패키지는 그대로 실행된다. 이 속성을 추가한 매니페스트에는 확장 스키마를 읽는 호스트가 필요하다.

## 프레임, 결과, 오류

프레임은 회전을 적용한 RGB24, 행 간 패딩 없이 좌상단부터 배열한다. 길이는 width × height × 3과 일치해야 한다. 타임스탬프는 첫 프레임 기준 밀리초이며 유한하고 음수가 아니며 프레임마다 엄격히 증가해야 한다. 호출은 인스턴스별로 직렬화한다. 영상 간 재사용은 위 계약을 따른다.

상태 0은 성공이다. 초기화 성공은 빈 출력이고, 처리 성공은 아래 유형의 UTF-8 JSON이다. 상태 1은 모듈 오류이며 출력은 `{"code":"model-load-failed","message":"..."}` 형태다. 그 외 상태, 트랩, 잘못된 결과는 호스트 오류로 처리한다. 호스트는 오류·취소 후 해당 작업을 중단한다. 워커 강제 종료 시에는 인스턴스 전체를 폐기한다.

| 유형 | 프레임 결과 |
| --- | --- |
| 자세 | 미검출은 `null`. 검출 시 `landmarks2dList`는 사람별 관절 이름→정규화 좌표 `[x,y,z]` 맵, `visibilityScoreList`는 대응하는 이름→신뢰도 맵이다. `landmarks3d`는 첫 번째 사람의 관절 이름→CV-Val 좌표계의 미터 단위 좌표 맵이며 2D 전용 모델은 `null`을 반환한다. 2D의 x는 오른쪽, y는 아래로 증가한다. 3D는 x가 오른쪽, y가 위쪽, z가 카메라에서 멀어지는 방향이며 원점은 골반 중심이다. 2D의 z는 x와 같은 정규화 스케일의 상대 깊이이며 작은 값이 카메라에 가깝다. |
| 공 | 신뢰도 내림차순 후보 배열. 후보마다 `bbox: [x,y,width,height]`, `confidence`, 선택적 `classId`를 제공한다. |
| 배트 | 신뢰도 내림차순 후보 배열. 공과 동일한 박스 규격에 선택적 `maskConfidenceMap`을 추가한다. 마스크는 박스가 아닌 전체 영상 영역에 대응하는 직사각형 행렬이다. |

박스는 좌상단 기준 원본 프레임 픽셀 단위이며 영상 경계로 제한한다. 신뢰도와 마스크 값은 0~1이다. 좌표는 유한해야 한다. 공·배트 미검출은 빈 배열이다. 파일 출력과 화면 표시는 호스트가 담당한다.

### 별도 엔진을 선언하는 패키지

v2의 선택적 `engine` 선언은 엔진 연결 ABI 버전, 필수 CPU Wasm 경로,
브리지가 가져올 함수 이름 목록을 지정한다. 선택적 GPU 변형은 Wasm 경로와
필요한 호스트 기능 이름을 지정한다. 두 경로는 `files`에 크기와 SHA-256으로
등록하고 브리지, 모델, 설정 자산과 별개여야 한다.

브리지는 엔진 함수를 `cvval_engine`에서 가져오고 기존 `cv_*`를 내보낸다.
엔진과 브리지는 각자 최대 크기를 선언한 선형 메모리를 사용한다. 선택된 엔진과
브리지의 최대 메모리 합은 512 MiB 이하다. 모듈 간 복사는 호스트에서 범위를 확인한다. GPU 기능을 제공하지 않는 호스트는 CPU 변형을 선택한다.
실제 함수 시그니처와 import 허용 목록은 연결기 구현과 함께 검증한다.
엔진을 선언하지 않은 패키지는 기존 단일 모듈 계약을 사용한다.

설치기는 CPU 엔진 연결을 검증한 뒤 검증된 엔진 파일을 SHA-256으로 공유한다.
GPU 변형이 있으면 GPU 장치 없이도 바이너리, 함수 시그니처, 메모리 상한을 검사한다.
이 구조 검사는 GPU 호스트 import의 실제 지원이나 추론 출력을 보증하지 않는다.
공용 워커가 CPU 엔진을 인스턴스화한다. 브리지는 초기화·추론 중
`cvval.engine_write(bridgePtr, enginePtr, length)`와
`cvval.engine_read(enginePtr, bridgePtr, length)`를 호출할 수 있다. 엔진은
이 함수를 쓰는 패키지에서 `memory`를 내보내야 한다. 반환값은 복사한
바이트 수이며 범위 오류나 초기화·추론 외 호출은 -1을 반환한다.
브라우저 워커는 OffscreenCanvas에서 WebGL 2와 `EXT_color_buffer_float`를
사용할 수 있으면 `webgl2-rgba32f-v1` 기능을 제공한다. 이 변형의 엔진은
`cvval_webgl2.dispatch(shaderPtr, shaderLen, inputPtr, outputPtr, width, height) -> i32`를
가져올 수 있다. 모든 인수는 i32이고 포인터는 엔진 메모리 기준이다. 셰이더는 최대
16 KiB의 GLSL ES 3.00 프래그먼트 소스이며 입력 텍스처 uniform 이름은
`cvval_input`이다. 입력과 출력은 같은 크기의 RGBA32F이며 각 변은 최대 1024다.
호출은 GPU 결과를 출력 메모리에 동기적으로 쓰고 성공 시 0, 실패 시 -1을 반환한다.
기능을 제공하지 않는 워커는 CPU 변형을 선택한다.

네이티브 호스트(독립 CLI와 Electron)는 `engine.onnx`가 있으면 CPU 엔진 대신 이 변형을 사용한다.
`path`는 전처리·후처리 엔진이고 `models`는 호스트의 ONNX Runtime이 실행할 모델 목록이다.
매 프레임 실행하는 모델은 `everyFrame`을 `true`로 둔다. 호스트는 이 모델에만 실행 장치
자동 선택을 적용하고 나머지는 CPU로 실행한다. 모델은 입력이 하나이고 입력 크기가 고정된
float32 모델이어야 한다. 엔진은 `cvval_onnx`에서 두 함수를 가져온다. 모든 값은 i32이고
포인터는 엔진 메모리 기준이다.

- `run(model, inputPtr, count)`는 `models` 순서의 모델을 실행하고 0을 반환한다. `count`는 float 개수다.
- `read(model, output, targetPtr, capacity)`는 마지막 실행의 출력을 복사하고 float 개수를 반환한다.

잘못된 호출이나 추론 실패는 트랩으로 처리한다. JavaScript 호스트는 `engine.onnx`의 파일을 내려받거나
읽지 않고 기존 엔진을 사용한다. 이 선언을 모르는 이전 버전의 앱에는 패키지를 설치할 수 없다.

`webgl2-rgba32f-v2`는 `dispatch`에 더해 텍스처 핸들을 제공한다. 텍스처는 같은
엔진 세션 안에서 여러 연산에 사용할 수 있다. 모든 인수와 반환값은 i32다.

- `create(width, height)`는 양수 RGBA32F 핸들을 반환한다.
- `upload(handle, pointer)`와 `download(handle, pointer)`는 전체 텍스처를 복사한다.
- `run(shaderPtr, shaderLen, inputsPtr, count, outputHandle)`은 엔진 메모리의
  little-endian 핸들 배열에서 1~8개 입력을 읽고 `cvval_input0`부터 바인딩한다.
  입력과 출력 텍스처의 크기는 서로 다를 수 있다. 출력 핸들을 입력에 포함할 수 없다.
- `release(handle)`는 텍스처를 해제한다. 세션이 끝날 때 남은 텍스처도 해제된다.

실패 시 -1이며, `create`를 제외한 성공은 0이다. 세션당 텍스처는 최대 256개,
RGBA32F 저장량은 합계 128 MiB다.
