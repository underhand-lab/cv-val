# 릴리스 절차

## 1. 릴리스 준비

작업 브랜치에서 버전을 올리고 `docs/release-note/latest.md`를 작성합니다. 버전은 `package.json`에서만 정하며, 태그는 직접 만들지 않습니다.

```sh
npm version 1.0.0 --no-git-tag-version
```

`docs/guide/`의 내용을 확인하고 `docs/guide/configure.yaml`의 `version`도 같은 값으로 올립니다. 두 값이 다르면 릴리스가 빌드 전에 실패합니다.

`latest.md`를 새로 쓰기 전에, 이전 버전의 노트를 그 노트의 버전 이름으로 복사해 보관합니다. 예를 들어 `0.1.2-alpha`에서 `0.1.2-beta`로 올린다면 다음과 같이 합니다.

```sh
cp docs/release-note/latest.md docs/release-note/v0.1.2-alpha.md
```

보관한 파일은 배포에 쓰이지 않습니다.

릴리스 노트 파일은 GitHub Release 본문으로 사용됩니다. 파일이 없으면 GitHub가 커밋 기록을 바탕으로 노트를 자동 생성합니다.

## 2. 검토 태그 올리기

`main`에 반영하기 전에 검토할 커밋에 `review/<이름>` 형식의 태그를 올립니다. 예:

```sh
git tag review/1.0.0 <commit>
git push origin review/1.0.0
```

GitHub Actions는 PR 검증과 같은 자동 검사를 수행합니다. 이 태그는 배포하거나 Release를 만들지 않습니다. 검토 워크플로가 모두 성공한 것을 확인한 뒤 다음 단계로 진행합니다.

## 3. `main`에 반영

`main`에 push되면 `v<package.json 버전>` 태그가 있는지 확인합니다. 태그가 있으면 아무것도 하지 않습니다. 없으면 웹, Windows/macOS 앱과 CLI, Android APK, 사용 설명서를 빌드하고, 모두 성공한 경우에만 태그와 GitHub Release를 만들고, 이어서 GitHub Pages에 배포합니다.

빌드가 실패하면 태그가 생기지 않으므로, 수정해 `main`에 다시 반영하면 같은 버전으로 다시 시도합니다. 일시적인 실패는 Actions에서 실패한 job만 다시 실행합니다. Release를 만든 뒤 Pages 배포가 실패한 경우에도 실패한 job만 다시 실행합니다. 전체를 다시 실행하면 태그가 이미 있어 건너뜁니다.

사용 설명서는 `docs/guide/`의 Markdown을 [outpost](https://github.com/chess-freak/outpost)로 빌드해 앱과 함께 배포합니다. 소개와 설명서는 `https://underhand-lab.github.io/cv-val/`, 웹 앱은 그 아래 `app/`입니다. 릴리스마다 설명서 빌드를 `cv-val-manual.tar.gz`로 Release에 첨부합니다. 설명서는 배포할 때 모두 모아 `versions/<태그>/`에 게시합니다. 첨부 파일을 지우면 해당 버전의 설명서가 사라집니다. 설명서만 고친 경우에도 새 버전을 배포할 때 반영됩니다.

로컬 미리보기는 `npx github:chess-freak/outpost#v2 preview docs/guide`입니다.

Actions에서 수동 실행(`workflow_dispatch`)하면 빌드만 하고 배포하거나 태그를 만들지 않습니다.

## 검토 범위

검토 태그는 자동화된 PR CI 검사만 수행합니다. 실제 기기·OS 확인이나 모델 정확도·성능 측정처럼 CI가 판정할 수 없는 점검은 [배포 전 점검 목록](../pre-release.md)을 별도로 확인합니다.
