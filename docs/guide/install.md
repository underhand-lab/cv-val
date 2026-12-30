# 설치

## 어떤 것을 쓸지

| 종류 | 알맞은 경우 |
| --- | --- |
| [웹 앱](https://underhand-lab.github.io/cv-val/app/) | 설치 없이 바로 써 볼 때 |
| 데스크톱 앱 | 긴 영상이나 큰 모델을 자주 분석할 때 |
| [CLI](cli.md) | 분석을 자동화할 때 |

## 권장 사양

| 데스크톱 | 최소 | 권장 |
| --- | --- | --- |
| 운영체제 | macOS 14(Apple Silicon), Windows 10 64비트 | 최신 macOS, Windows 11 |
| CPU | Apple Silicon 또는 x64 4코어 | Apple Silicon M 시리즈 또는 최근 x64 8코어 |
| 메모리 | 8GB | 16GB |
| 저장 공간 | SSD 여유 12GB | SSD 여유 25GB |

GPU는 없어도 됩니다. 저장 공간에는 앱(약 2.4GB)과 영상 임시 저장(영상당 최대 8GiB, 전체 최대 16GiB)이 포함됩니다.

## Windows

1. `cv-val.exe`를 내려받아 실행합니다.
2. "Windows의 PC 보호" 화면이 나오면 **추가 정보 → 실행**을 선택합니다.

## macOS

1. `cv-val.dmg`를 열고 cv-val을 **응용 프로그램** 폴더로 옮깁니다.
2. 처음 실행할 때 차단되면 **시스템 설정 → 개인정보 보호 및 보안**에서 **그래도 열기**를 선택합니다.
3. "손상되었기 때문에 열 수 없습니다"라고 나오면 터미널에서 아래 명령을 실행합니다. 이 저장소의 Releases에서 받은 파일에만 사용하세요.

```sh
xattr -dr com.apple.quarantine /Applications/cv-val.app
```

## Android와 iOS

Android용 APK는 [GitHub Releases](https://github.com/underhand-lab/cv-val/releases)에 디버그 빌드(`app-debug.apk`)로 올라갑니다. Android 7.0 이상에 설치할 수 있습니다. iOS 앱은 배포 파일을 제공하지 않습니다.
