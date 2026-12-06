# 릴리스 절차

## 1. 릴리스 노트 준비

`docs/release-note/latest.md`를 작성하고 변경 사항과 주의할 점을 기록합니다. 이 파일은 다음 릴리스에서 GitHub Release 본문으로 사용됩니다. 파일이 없으면 GitHub가 커밋 기록을 바탕으로 노트를 자동 생성합니다.

릴리스 노트 파일과 릴리스할 코드를 하나의 커밋으로 준비해 `main`에 반영합니다. 검토와 배포 태그는 모두 이 커밋을 가리켜야 합니다.

## 2. 검토 태그 올리기

검토할 커밋에 `review/<이름>` 형식의 태그를 올립니다. 예:

```sh
git tag review/1.0.0 <commit>
git push origin review/1.0.0
```

GitHub Actions는 PR 검증과 같은 자동 검사를 수행합니다. 이 태그는 배포하거나 Release를 만들지 않습니다. 검토 워크플로가 모두 성공한 것을 확인한 뒤 다음 단계로 진행합니다.

## 3. 배포 태그 올리기

검토가 성공하면 같은 커밋에 버전 태그를 추가해 push합니다.

```sh
git tag v1.0.0 <commit>
git push origin v1.0.0
```

`v*` 태그는 GitHub Pages 배포, Windows/macOS 앱 및 CLI 빌드, GitHub Release 생성을 실행합니다. `docs/release-note/latest.md`가 태그 커밋에 있으면 Release 본문으로 사용합니다.

## 검토 범위

검토 태그는 자동화된 PR CI 검사만 수행합니다. 실제 기기·OS 확인이나 모델 정확도·성능 측정처럼 CI가 판정할 수 없는 점검은 [배포 전 점검 목록](../pre-release.md)을 별도로 확인합니다.
