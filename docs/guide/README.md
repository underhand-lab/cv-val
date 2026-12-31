# CV-Val

**컴퓨터(PC)**

![투구 영상을 자세 분석한 화면. 왼쪽에 관절을 겹쳐 그린 영상, 오른쪽에 3D 자세와 각도 그래프가 있다 (PC)](images/overview-pc.jpg)

| 태블릿 | 모바일 |
| :---: | :---: |
| ![투구 영상을 자세 분석한 화면. 왼쪽에 관절을 겹쳐 그린 영상, 오른쪽에 3D 자세와 각도 그래프가 있다 (태블릿)](images/overview-tablet.jpg) | ![투구 영상을 자세 분석한 화면. 왼쪽에 관절을 겹쳐 그린 영상, 오른쪽에 3D 자세와 각도 그래프가 있다 (모바일)](images/overview-mobile.jpg) |

CV-Val은 야구 영상에서 자세, 공, 배트의 움직임을 추출하고 검증하는 컴퓨터 비전 분석 도구입니다. 분석한 결과는 영상, 3D 자세, 그래프, 표로 프레임마다 확인합니다.

**[웹 앱 열기 →](https://underhand-lab.github.io/cv-val/app/)** 설치 없이 브라우저에서 분석합니다.

## 다운로드

### 데스크톱 앱

<div class="downloads primary">
  <a href="https://github.com/underhand-lab/cv-val/releases/latest/download/cv-val.exe">
    <strong>Windows 다운로드</strong>
    <span>Windows 10 이상 · 64비트 · .exe</span>
  </a>
  <a href="https://github.com/underhand-lab/cv-val/releases/latest/download/cv-val.dmg">
    <strong>macOS 다운로드</strong>
    <span>macOS 14 이상 · Apple Silicon · .dmg</span>
  </a>
</div>

설치 방법은 [설치](install.md)를 보세요.

### 명령줄 도구(CLI)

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

화면 없이 영상을 분석하거나 여러 작업을 스크립트로 처리할 때 씁니다. 사용법은 [CLI](cli.md)를 보세요.

지난 버전의 파일은 [GitHub Releases](https://github.com/underhand-lab/cv-val/releases)에서 받습니다.

## 할 수 있는 일

- **자세 분석:** 관절 각도, 각속도, 속도, 높이, 지면 반력 관련 지표를 계산합니다.
- **공 추적:** 야구공의 위치를 찾고 궤적을 분석합니다.
- **배트 추적:** 배트 영역을 찾고 궤적을 확인합니다.
- **패널 화면:** 영상, 3D 자세, 그래프, 표, 편집 도구를 원하는 배치로 놓습니다.
- **파일 저장:** 분석 결과를 저장하고 다시 엽니다.

## 사용 설명서

- [설치](install.md)
- [시작하기](getting-started.md)
- [화면 사용법](workspace.md)
- [결과 보기](results.md)
- [자세 분석](pose.md)
- [공 추적](ball.md)
- [배트 추적](bat.md)
- [모델 관리](models.md)
- [파일과 명령](files-and-commands.md)
- [CLI](cli.md)
- [AI 에이전트용 CLI 안내](ai-agents.md)
- [문제 해결](troubleshooting.md)
