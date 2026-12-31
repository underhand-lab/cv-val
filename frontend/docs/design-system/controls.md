# 공용 컨트롤과 상태

공용 UI는 [UIBridge](../../shared/shared/bridges/UIBridge.ts)에서 가져옵니다. 아래의 권장 사항은 기존 구현 전체의 준수 여부와 구분합니다.

## 버튼과 접기

[Button](../../shared/shared/components/ui-brick/react-web/common/Button.tsx)은 네이티브 버튼 속성과 ref를 전달합니다. 주요 실행, 내비게이션, 아이콘 버튼은 패딩과 글자 크기로 구분합니다. 공용 및 네이티브 버튼의 표면은 94% 불투명도의 테마 배경과 36px 블러를 사용합니다. 블러를 지원하지 않는 환경에서는 같은 단색 배경을 사용합니다. 선택·확장 상태는 배경과 하단 표시로 구분합니다. 비활성 상태는 불투명도와 네이티브 disabled로 표시하며, 키보드 포커스에는 2px 윤곽선을 적용합니다. 패널 레이아웃의 추가·닫기와 탭 설정은 패널 기본 버튼 스타일을 사용합니다.

아이콘 버튼에는 번역된 접근 가능한 이름을 제공하고 장식 SVG에는 `aria-hidden`을 둡니다. 폼 제출이 목적이 아니면 `type="button"`을 지정합니다. 열림 상태를 제어하는 버튼은 실제 상태와 `aria-expanded`를 맞춥니다. 닫기 버튼이 여러 개라면 대상까지 구별할 수 있는 이름을 권장합니다.

[Toggle](../../shared/shared/components/ui-brick/react-web/common/Toggle.tsx)은 버튼, `aria-expanded`, `aria-controls`를 사용하며 접힌 영역은 `inert`로 처리합니다. Tab과 Enter/Space로 탐색하는 패턴입니다.

## 입력

| 종류 | 현재 구현과 사용 지침 |
| --- | --- |
| [Select](../../shared/shared/components/ui-brick/react-web/common/Select.tsx) | 네이티브 select. 옵션의 표시명과 값을 분리할 수 있으며 표면과 글자에 테마를 사용합니다. 외부 라벨은 입력과 프로그래밍 방식으로 연결하는 것을 권장합니다. 현재 기본 `outline`이 제거되어 포커스 표시 검토가 필요합니다. |
| [SearchableSelect](../../shared/shared/components/SearchableSelect.tsx) | 상단 모듈·작업 검색, 언어·글꼴, 분석 모델에서 사용합니다. 포커스하면 목록이 열리고 바로 입력할 수 있습니다. 방향키로 이동하고 Enter로 선택합니다. 바깥 클릭, 포커스 이동, Escape로 닫습니다. 설정 입력은 닫을 때 현재 선택값을 표시합니다. |
| [숫자](../../shared/shared/components/ui-brick/react-web/common/input/InputNumber.tsx), [텍스트](../../shared/shared/components/ui-brick/react-web/common/input/InputText.tsx) | 네이티브 입력을 사용합니다. 이름, 단위, 허용 범위와 오류를 입력 가까이에 제공하고 빈 값과 0을 구분합니다. |
| [체크박스](../../shared/shared/components/ui-brick/react-web/common/input/InputCheckbox.tsx) | 설정의 켜짐/꺼짐에 사용합니다. 라벨과 현재 상태를 함께 표시하고 색상만으로 상태를 전달하지 않습니다. |
| [색상](../../shared/shared/components/ui-brick/react-web/common/input/InputColor.tsx) | 색상 선택 팝업을 사용합니다. 계열 이름과 색상을 함께 보여 주고 사용자가 변경한 색의 구분 가능성을 확인합니다. |
| [슬라이더](../../shared/shared/components/ui-brick/react-web/common/input/InputSlider.tsx) | 현재 사용자 정의 포인터·터치 컨트롤입니다. 24px 영역, 6px 트랙, 16px 손잡이를 사용하고 단계에 맞춰 값을 제한합니다. 네이티브 range 또는 동등한 키보드·이름·값 의미를 현재 제공하지 않으므로 접근성 개선이 필요합니다. |
| [파일](../../shared/shared/components/ui-brick/react-web/common/input/InputFile.tsx) | 파일 선택에 사용합니다. 선택 가능한 종류와 실패 시 조치를 사용자가 이해할 수 있어야 합니다. |

검색형 선택과 색상 팝업은 작업 공간 팝업 표시를 사용합니다. 입력을 추가할 때 라벨, 기본값, 단위, 유효 범위, 도움말, 오류, 비활성 및 로딩 상태를 함께 설계합니다. placeholder를 유일한 라벨로 사용하지 않습니다.

웹과 모바일에서 글자를 입력하는 칸은 글자 크기를 16px 이상으로 둡니다. 모바일 브라우저는 그보다 작은 입력창에 포커스하면 화면을 확대합니다. Electron 제목 표시줄의 검색창(13px)은 예외입니다. 입력 칸의 포커스 테두리와 체크박스 등의 강조색은 `primary`를 사용합니다.

## 모달과 분석 상태

[Modal](../../shared/shared/components/Modal.tsx)은 body에 포털로 열리고 제목, 콘텐츠, 닫기 버튼을 표시합니다. 배경 클릭은 닫고 내부 클릭은 전파를 막습니다. 공용 팝업 배경은 `playbackBackground`입니다. 현재 구현에는 대화상자 역할, 포커스 이동·가두기·복귀 및 Escape 처리가 명시되어 있지 않습니다. 이를 이미 제공한다고 가정하지 않습니다.

[분석 모달](../../shared/packages/cv-val-ui/gui/component/VideoProcessorModal.tsx)은 분석 설정과 처리 상태, 진행 프레임 수, 모델 전송과 취소, 오류 상세를 다룹니다. 새 상태를 설계할 때 다음을 구분합니다.

- 준비: 입력과 설정, 시작 조건을 설명합니다.
- 진행: 작업 이름과 가능한 경우 현재 값/전체 값을 보여 줍니다. 취소 가능 여부를 명확히 합니다.
- 취소 중: 중복 요청을 막고 완료될 때까지 상태를 유지합니다.
- 실패: 원인과 사용자가 시도할 수 있는 다음 행동을 제공합니다.
- 빈 상태: 데이터가 아직 없는지, 선택한 항목이 없는지 구분합니다.

진행과 오류의 보조 기술 알림, 모달 포커스 관리는 별도 검증과 구현이 필요한 목표입니다.
