# 브랜치별 작업 문서

작업 기록은 브랜치별 디렉터리에 두고, 각 작업은 별도 Markdown 문서로 관리합니다.

```sh
node scripts/working-path.mjs
```

명령은 `working/<브랜치 키>/` 디렉터리를 출력합니다. 브랜치 키는 기존과 같은 UTF-8 바이트 퍼센트 인코딩을 사용합니다. Detached HEAD는 전체 커밋 해시를 디렉터리 이름으로 씁니다.

```text
working/
  README.md
  branch-main/
    README.md             # 작업 문서 색인
    current.md            # 진행 중인 작업의 상태
    tasks/
      001-task-name.md
      002-another-task.md
```

- 시작할 때 현재 브랜치 디렉터리의 `README.md`와 `current.md`를 읽습니다. 없으면 템플릿으로 생성합니다.
- 새 작업마다 `tasks/NNN-short-title.md`를 만들고, 계획·진행·결정·검증·남은 일을 그 문서에 기록합니다. 완료한 작업은 완료 상태와 핵심 결과를 문서에 남깁니다.
- `current.md`에는 현재 진행 중인 작업만 둡니다. 작업 시작 시 제목과 문서 링크를 넣고, 완료 시 비우거나 다음 작업 링크로 교체합니다.
- 계획과 `current.md`의 다음 작업에는 현재 로컬 환경에서 직접 실행할 수 있는 항목만 적습니다. 다른 OS나 원격 CI에서만 가능한 작업은 계획에 넣거나 사용자에게 검증을 요구하지 않고, 필요하면 제한 사항만 기록합니다.
- 브랜치 디렉터리의 `README.md`에는 해당 브랜치 작업 문서를 링크하고 상태를 유지합니다.
- 새 브랜치에서는 다른 브랜치 기록을 복사하거나 수정하지 않습니다. 필요한 맥락은 새 작업 문서에 요약하고 원본 문서를 링크합니다.
- 기존 단일 파일 기록을 발견하면 제목별 작업 문서로 나누어 보존하고 색인 링크로 연결합니다. 이력 내용은 임의로 삭제하지 않습니다.

## 새 작업 문서 양식

```markdown
# 작업 제목

## Goal

-

## Plan

- [ ] 1단계
- [ ] 2단계
- [ ] 3단계

## Progress

-

## Decisions

-

## Pending

-

## Issues

-

## Change Log

- YYYY-MM-DD — 작업 시작
```

## 현재 작업 문서 양식

```markdown
# Current Task

- 작업: [제목](tasks/NNN-short-title.md)
- 상태: 진행 중
- 다음 작업:
  -
```
