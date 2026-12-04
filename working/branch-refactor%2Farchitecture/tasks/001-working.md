### working 브랜치별 작업 문서 구조 개편

- [x] 브랜치 기록 경로를 디렉터리로 바꾸고 작업별 문서로 나눈다.
- [x] `AGENTS.md`, `working/README.md`, 경로 출력 스크립트와 기존 문서 링크를 새 규칙에 맞춘다.
- [x] 기존 브랜치 이력을 보존하고 경로·링크·diff를 확인한다.

- 생성 경로는 `working/<브랜치 키>/`이며 디렉터리 안에 색인과 작업별 Markdown 문서를 둔다.
- 단일 기록 파일에 누적된 여섯 브랜치의 기록을 브랜치 디렉터리로 이동했다. Refactor 기록은 작업 제목 기준 114개 문서와 기존 진행 맥락 문서 1개로 나누고, 나머지 브랜치도 작업별 파일과 기존 Current Task 맥락 파일로 분리했다.
- `AGENTS.md`와 `working/README.md`를 새 흐름으로 변경하고 `working-path.mjs`가 브랜치 디렉터리를 출력하게 했다. `todo.md`와 백엔드 점검 문서의 경로 링크를 갱신했다.
- `node scripts/working-path.mjs`가 현재 디렉터리 `working/branch-refactor%2Farchitecture`를 반환하는 것을 확인했다. 색인 및 현재 작업 링크의 대상을 확인했고, 구형 파일 경로 참조가 남지 않았으며 `git diff --check`도 통과했다.
