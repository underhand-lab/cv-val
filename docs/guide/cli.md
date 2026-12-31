# CLI

화면 없이 영상을 분석하고 분석 파일을 검사, 검증, 변환하는 도구입니다. Node.js는 필요하지 않습니다.

<div class="downloads secondary">
  <a href="https://github.com/underhand-lab/cv-val/releases/latest/download/cv-val-cli-windows.tar.gz">
    <strong>Windows CLI</strong>
    <span>64비트 · .tar.gz</span>
  </a>
  <a href="https://github.com/underhand-lab/cv-val/releases/latest/download/cv-val-cli-macos-arm64.tar.gz">
    <strong>macOS CLI</strong>
    <span>Apple Silicon · .tar.gz</span>
  </a>
</div>

## 설치

압축 파일을 새 폴더에 풀고 실행합니다. 함께 들어 있는 ONNX Runtime과 `models` 폴더는 실행 파일과 같은 위치에 두어야 합니다. 기본 모델은 약 1.1GiB를 차지합니다.

```sh
mkdir cv-val-cli
tar -xzf cv-val-cli-macos-arm64.tar.gz -C cv-val-cli
cd cv-val-cli
./cv-val --help
```

Windows에서는 `cv-val.exe --help`로 실행합니다. macOS에서 실행이 차단되면 폴더에 `xattr -dr com.apple.quarantine .`을 실행합니다. 이 저장소의 Releases에서 받은 파일에만 사용하세요.

## 분석하기

```sh
./cv-val analyze --input sample.mp4 --type ball --model yolo11n-ball --json
./cv-val analyze --input sample.mp4 --type pose --json
```

`--type`은 `pose`, `ball`, `bat` 중 하나입니다. `--model`을 생략하면 각각 `mediapipe-pose-lite`, `yolo11n-ball`, `yolo11n-bat`을 씁니다. 결과는 `.pipeline.json` 파일이며 앱의 **불러오기**로 열 수 있습니다. `--frames`로 처리할 프레임 수를 제한합니다.

## 분석 결과 확인

`analyze`가 만든 `.pipeline.json`은 `inspect`, `validate`, `export`로 읽습니다.

```sh
./cv-val inspect --input sample.pipeline.json --json
./cv-val validate --input sample.pipeline.json --json
./cv-val export --input sample.pipeline.json --format csv
```

`inspect`는 모델, 프레임 수, 대상별 검출 프레임 수(`detectedFrames`)를 보여줍니다. CSV는 프레임과 대상마다 한 줄이며, JSON으로 내보내면 `.pipeline.export.json` 파일을 만듭니다.

## 그 밖의 명령

| 명령 | 하는 일 |
| --- | --- |
| `decode --input sample.mp4 --frames-dir ./frames` | 영상을 프레임으로 저장합니다 |
| `models --json` | 사용할 수 있는 모델을 봅니다 |
| `models --add-model ./package.zip` | 모델 패키지를 설치합니다 |
| `inspect --input sample.cvbl` | 분석 파일의 내용을 봅니다 |
| `validate --input sample.cvbl` | 분석 파일을 검증합니다 |
| `export --input sample.cvbl --format csv` | CSV로 내보냅니다 |

AI 에이전트에게 맡길 때는 [AI 에이전트용 CLI 안내](ai-agents.md)를 함께 전달합니다. 배포본에는 `AGENTS.md`로 들어 있습니다.

`--json`을 붙이면 결과를 JSON 하나로 출력합니다. 실패하면 `ok: false`와 `error.code`가 나옵니다.
