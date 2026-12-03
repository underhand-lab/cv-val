## main의 디자인 시스템 변경 반영 및 브랜치 정리

- [x] `main`과 `chore/design-change`의 커밋·트리를 비교한다. 두 브랜치의 트리 해시가 같아 디자인 변경이 이미 `main`에 반영된 것을 확인했다.
- [x] 기능 브랜치의 디자인 시스템 커밋 4개를 제외하고 모델 작업 커밋을 `main` 위로 리베이스한다.
- [x] 재적용된 변경과 파일 상태를 확인하고 이 기록의 커밋 참조를 갱신한다.
- [x] 브랜치 그래프와 작업 트리 상태를 최종 확인한다.
- `git rebase --onto main 3116cdb feat/wasm-model-backend`가 충돌 없이 완료됐다. `feat/wasm-model-backend`의 공통 조상은 이제 `main`이며, 디자인 시스템 4개 커밋은 기능 브랜치 이력에서 빠졌다. `chore/design-change`는 보존했다.
- 리베이스 후 모델 작업 커밋은 `ee77adc`, `051676d`, `c883617`, `79608a0`, `13fed14`, `10acd37`로 재작성됐다. 디자인 시스템 작업은 `main`과 `chore/design-change`의 동일 트리에 이미 포함되어 별도 병합을 만들지 않았다.
