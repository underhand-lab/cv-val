# 워크스페이스 명령

워크스페이스 헤더 검색창에서 설정, 분석 작업 선택, 파일 저장·열기, 쐐기 편집, 모듈 관리를 실행할 수 있습니다. 명령 ID나 화면에 표시되는 한국어·영어 이름으로 검색합니다. 위·아래 방향키로 결과를 고르고 Enter로 선택하거나 Esc로 목록을 닫습니다. 인수 입력을 안내하는 결과를 선택하면 명령 이름이 검색창에 채워집니다. 인수를 입력한 다음 실행 결과 항목을 선택합니다.

## 입력 문법

- 명령 이름과 인수를 공백으로 구분합니다. 명령 이름은 대소문자를 구분하지 않습니다.
- 공백이 들어간 글꼴, 경로, 메모, 모듈 이름은 큰따옴표로 감쌉니다. 큰따옴표 안에서 `\"`는 큰따옴표, `\\`는 역슬래시를 뜻합니다.
- `Setting.Font="Avenir Next"`와 `Load="./analysis.cvval"`처럼 `Setting.Font`와 `Load`에는 등호를 사용할 수 있습니다.
- `>`를 입력하면 추가 가능한 모듈만 표시됩니다. 예를 들어 `> Graph`를 입력한 뒤 모듈을 선택하면, 마지막으로 조작한 패널을 사용할 수 있을 때 그 패널의 활성 탭 뒤에 모듈을 배치합니다. 패널의 추가 버튼에서 연 검색은 해당 패널에 배치합니다.

## 명령 목록

대괄호는 생략할 수 있는 인수, 꺾쇠괄호는 실제 값으로 바꿔 입력할 자리입니다.

| 명령 | 동작 |
| --- | --- |
| `Setting.Open [<section>]` | 설정을 엽니다. 영역은 `appearance`, `package`, `plugins`, `module`, `overlays` 중 하나입니다. `Setting.Open package`는 패키지 관리를 엽니다. |
| `Setting.Font <font>` | 앱 글꼴을 바꿉니다. 예: `Setting.Font "Avenir Next"`. |
| `Setting.Theme <mode>` | 테마를 `light` 또는 `dark`로 바꿉니다. |
| `Setting.Language <language>` | 표시 언어를 `ko` 또는 `en`으로 바꿉니다. |
| `Analysis.Open [<target> <model>]` | 열린 영상 데이터의 분석 설정을 엽니다. 열린 프레임이 없으면 영상 파일 선택기를 표시합니다. 인수를 주면 분석 대상과 사용 가능한 모델을 미리 선택합니다. 분석은 화면에서 실행합니다. |
| `Save` | 현재 분석 데이터를 저장합니다. 기존 호환 세션에 저장하거나 `.cvval`로 내보냅니다. |
| `Save.Pipeline` | 현재 파이프라인 결과를 `.pipeline.json`으로 내보냅니다. |
| `Load [<path>]` | 인수를 생략하면 파일 선택기를 엽니다. Electron에서는 `Load "./analysis.cvval"`처럼 경로를 지정할 수 있습니다. |
| `Wedge.Add [<frame> [<memo>]]` | 쐐기를 추가합니다. 프레임을 생략하면 현재 프레임을, 메모를 생략하면 기본 메모를 사용합니다. 예: `Wedge.Add 11 "메모, 초안"`. |
| `Wedge.Memo <frame> <memo>` | 지정한 프레임의 쐐기 메모를 수정합니다. 예: `Wedge.Memo 11 "새 메모"`. |
| `Wedge.Remove <frame>` | 지정한 프레임의 쐐기를 삭제합니다. 예: `Wedge.Remove 11`. |
| `Module.Add <module>` | 사용 가능한 모듈을 워크스페이스 패널에 추가합니다. 예: `Module.Add Graph`. |
| `Module.Import` | 등록할 모듈 파일을 선택합니다. |
| `Module.Restore <module>` | 복원 가능한 모듈을 복원합니다. |
| `Module.Remove <module>` | 모듈을 등록 목록에서 제거합니다. |

- Electron에서 상대 경로의 기준은 현재 열린 로컬 파일의 상위 디렉터리입니다. 기준 파일이 없으면 절대 경로를 사용합니다. Web과 모바일에서는 인수 없이 `Load`를 실행해 파일을 선택합니다.
- 쐐기 명령에는 화면에 표시되는 1부터 시작하는 프레임 번호를 입력합니다. 지정한 프레임에 쐐기를 추가해도 재생 위치는 그대로 유지됩니다.
- 모듈 인수는 정확히 일치하는 ID를 우선합니다. ID 또는 표시 이름의 일부가 한 항목에만 일치하면 그 항목을 사용합니다. 여러 항목이 일치하면 검색 결과에서 선택하거나 정확한 ID를 입력합니다.

## 구현 진입점

- [`command.ts`](../shared/apps/workspace/commands/command.ts)는 명령 이름, 도움말, 인수 개수와 타입을 정의하고 문자열을 `CommandRequest`로 변환합니다.
- [`WorkspaceCommandSearch.tsx`](../shared/apps/workspace/components/WorkspaceCommandSearch.tsx)는 명령 안내, 검색 결과, 직접 실행 항목을 구성합니다.
- [`useWorkspaceCommands.ts`](../shared/apps/workspace/commands/useWorkspaceCommands.ts)는 직접 입력과 버튼·선택 UI에서 전달한 요청을 실행합니다. 현재 상태와 플랫폼 지원 여부를 확인하고 성공, 취소, 파일 선택 대기, 실패를 처리합니다.
- [`AppPage.tsx`](../shared/apps/pages/AppPage.tsx)는 실행기를 헤더, 설정, 파일 선택기, 분석 및 편집 UI에 연결합니다.
