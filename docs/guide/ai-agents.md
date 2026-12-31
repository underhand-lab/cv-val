# AI 에이전트용 CLI 안내

셸 명령을 실행할 수 있는 AI 에이전트가 CV-Val CLI로 영상을 분석할 때 따르는 안내입니다. CLI 배포본에는 같은 내용이 `AGENTS.md`로 들어 있습니다.

## 순서

아래 `./cv-val`은 Windows에서 `cv-val.exe`입니다.

```sh
./cv-val models --json
./cv-val analyze --input pitch.mp4 --type pose --json
./cv-val inspect --input pitch.pipeline.json --json
./cv-val export --input pitch.pipeline.json --format csv --json
```

1. `models`로 사용할 수 있는 모델(`summary.models[].id`)을 확인합니다.
2. `analyze`를 실행하고 `outputs[0]`에서 결과 파일 경로를 얻습니다. `--type`은 `pose`, `ball`, `bat` 중 하나이며 한 번에 한 가지를 분석합니다.
3. `inspect`로 `summary.frameCount`와 `summary.detectedFrames`를 확인합니다. 검출 프레임이 거의 없으면 결과를 해석하기 전에 사용자에게 알립니다.
4. 값이 필요하면 `export`로 CSV를 만들어 필요한 행만 읽습니다. 결과 JSON은 커서 통째로 읽지 않는 편이 좋습니다.

처음 시험할 때는 `--frames 30`으로 앞부분만 분석합니다. 옵션은 `./cv-val <명령> --help`로 확인합니다.

## 출력 규칙

- `--json`을 붙이면 stdout에 JSON 하나만 출력합니다. 진행 메시지는 stderr로 나옵니다.
- 성공하면 `ok: true`, 실패하면 `ok: false`와 `error.code`, `error.message`가 있습니다.
- 종료 코드는 성공 0, 실패 1, 잘못된 사용 2입니다.

## 결과 파일

| 필드 | 내용 |
| --- | --- |
| `frames[].frameIndex`, `frames[].timestampUs` | 프레임 번호와 시각(마이크로초) |
| `frames[].targets.<대상>.status` | `detected`, `not_detected`, `unprocessed` |
| `frames[].targets.<대상>.items` | 검출 결과 |
| `targets.<대상>.definition` | `items`의 JSON Schema |
| `analysisTools`, `pluginErrors` | 플러그인 결과와 오류 |

CSV의 열은 `frame,timestampUs,target,status,items`이며 `items`는 JSON 문자열입니다.

## 주의

- `analyze`는 영상의 프레임을 현재 작업 디렉터리의 `<영상 파일 이름>.frames`에 저장합니다. 수백 MB 이상이 될 수 있으므로 작업용 디렉터리에서 실행하고, 끝나면 사용자에게 알리거나 지웁니다.
- 영상이 너무 길면 프레임을 저장하지 않고 분석하면서 디코딩합니다.
- 좌표와 지표의 의미를 추측하지 말고 `targets.<대상>.definition`을 확인합니다.
