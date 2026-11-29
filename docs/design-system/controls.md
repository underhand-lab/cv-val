# 공용 컨트롤

## Button

[Button](../../@shared/components/ui-brick/react-web/common/Button.tsx)은 네이티브 `button`의 속성과 ref를 전달합니다.

| 변형 | 용도 | 시각 상태 |
| --- | --- | --- |
| `primary` | 기본값. 모달의 확인, 분석 시작 등 주요 동작 | 강조 배경. 호버 시 배경색과 그림자 변경 |
| `navigation` | 웹·Electron·모바일 상단 메뉴 | 투명 배경과 내비게이션 텍스트. 호버 시 강조색 |
| `icon` | 패널 설정, 추가, 닫기 | 투명 배경과 현재 테마 텍스트 |

- 키보드 포커스는 현재 글자색의 2px 윤곽선으로 표시합니다. `disabled`는 네이티브 비활성 상태에 적용되며 스타일은 공용 불투명도와 커서를 사용합니다.
- 주요 버튼의 기본 배경은 `#6799fa`, 호버 배경은 `#5a8be0`, 텍스트는 `#111827`입니다. 두 테마 모두 기본 대비는 6.35:1, 호버는 5.24:1입니다. 글자색이나 배경색을 재정의할 때는 해당 조합의 대비를 다시 확인합니다.
- 아이콘으로만 의미를 전달하는 버튼에는 번역된 `aria-label`을 제공합니다. 버튼이 열림 상태를 제어하면 `aria-expanded`를 실제 상태와 일치시킵니다. 폼 제출 의도가 없으면 `type="button"`을 지정합니다.

```tsx
import { Button } from '@shared/bridges/UIBridge';

<Button
  type="button"
  variant="icon"
  aria-label={t('settings.title')}
  aria-expanded={settingsOpen}
  onClick={toggleSettings}
>
  <span aria-hidden="true">⚙️</span>
</Button>
```

패널에서는 [PanelModuleContainer](../../@packages/cv-val/gui/component/panel-module-container/PanelModuleContainer.tsx)가 설정 버튼을, [PanelGroup](../../@packages/panel-layout/components/PanelGroup.tsx)이 추가·닫기 버튼을 사용합니다. 플랫폼별 메뉴 적용 코드는 [navigation](../../@apps/common/components/navigation)에 있습니다.

## Toggle

[Toggle](../../@shared/components/ui-brick/react-web/common/Toggle.tsx)은 제목을 네이티브 버튼으로 렌더링합니다. 제목에 Tab으로 접근하고 Enter 또는 Space로 패널을 여닫습니다. `aria-expanded`가 열림 상태를 나타내며 `aria-controls`가 콘텐츠 영역을 가리킵니다. 접힌 영역은 `inert`로 처리해 내부 요소가 Tab 순서에 들어가지 않도록 합니다.

[디자인 시스템 개요](README.md)
