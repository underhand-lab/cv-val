# 테마와 토큰

원본은 [variables.ts](../../frontend/shared/shared/components/ui-brick/variables.ts)입니다. 아래 숫자는 별도 단위가 없으면 React 스타일에서 px입니다. 토큰은 모든 화면의 모든 값을 포괄하지 않습니다.

## 색상

| `vars` | 라이트 | 다크 | 현재 역할 |
| --- | --- | --- | --- |
| `primary` | `#6799fa` | `#6799fa` | 주요 동작, 진행 및 강조 |
| `secondary` | `rgb(28, 36, 74)` | 동일 | 내비게이션 등 짙은 바탕 |
| `navText` | `#c6cbdc` | 동일 | 내비게이션 글자 |
| `background` | `#e9edf5` | `#0c0f17` | 앱과 작업 공간 바탕 |
| `surface` | `#f3f6fc` | `#242b39` | 보조 표면, 테두리, 비활성 탭 |
| `box` | `#fff` | `#151923` | 패널 콘텐츠 바탕 |
| `playbackBackground` | `#dae4f5` | `#26334c` | 재생 컨트롤과 공용 팝업 바탕 |
| `sliderTrack` | `#70829f` | `#7185a6` | 슬라이더 트랙 |
| `text` | `#1c244a` | `#ddd` | 기본 글자 |
| `font` | `'Default', Arial, sans-serif` | 동일 | 기본 글꼴 및 대체 순서 |

색상 이름은 역할의 출발점입니다. 전경과 배경의 실제 조합을 각각 검토해야 하며 테마 전환 시 캔버스, 팝업, 아이콘도 확인합니다. 특히 현재 primary 배경의 흰 글자는 작은 일반 텍스트의 대비 목표 4.5:1에 미달하므로 이를 검증된 접근성 조합으로 취급하지 않습니다. 색상 변경은 별도 구현 작업이 필요합니다.

## 공용 값

| 그룹 | 이름과 값 |
| --- | --- |
| 글자 크기 | `compact` 12, `mobile` 14, `body` 15, `control` 16, `heading` 20 |
| 간격 | `xxs` 2, `xs` 4, `sm` 8, `md` 10, `lg` 16, `xl` 20 |
| 모서리 | `sm` 5, `md` 10 |
| 버튼 | 흰 텍스트 `#fff`, 호버 `#5a8be0`, 비활성 불투명도 0.45, 포커스 `2px solid currentColor` |
| 버튼 동작 | 배경·그림자·이동 0.3초, 호버 시 위로 3px 이동; 내비게이션 색상 0.2초 |
| 체크박스 스위치 | 32×18, 손잡이 14, 전환 0.2초 |
| 기타 | `update`, `glass`에 업데이트 및 반투명 표면 값 정의 |

화면별 예외로 패널 제목 12px, 그래프·표 제목 18px, 탭 안쪽 여백 `6px 12px` 등이 있습니다. 이를 새로운 전역 크기 체계로 간주하지 않습니다. 아이콘은 현재 색을 상속하는 SVG를 우선 사용하고 아이콘만 있는 버튼에 이름을 제공합니다.

## 테마 흐름

1. `getSystemTheme()`은 저장된 선택을 우선하고, 없으면 시스템 다크 설정, 그 외에는 라이트를 사용합니다.
2. [main.tsx](../../frontend/shared/src/main.tsx)의 `installDocumentStyles()`가 전역 규칙과 CSS 변수를 등록합니다.
3. `setThemeMode()`가 `vars`를 제자리에서 갱신하고 선택을 저장하며 문서 CSS 변수를 반영합니다. 앱 상태 갱신은 React 화면의 재렌더를 유도합니다.
4. 사용자가 저장한 글꼴은 테마 변경 후에도 유지됩니다.

문서 CSS 변수는 현재 `--cv-primary`, `--cv-secondary`, `--cv-background`, `--cv-text`, `--cv-surface`, `--cv-font`입니다. 모든 `vars` 값이 CSS 변수로 노출되는 것은 아닙니다. CSS 문자열에서 숫자 토큰을 사용할 때는 단위를 명시합니다. 캔버스처럼 React 스타일만으로 갱신되지 않는 출력은 테마 변경에 따른 다시 그리기를 확인합니다.

```tsx
import { Div, uiTokens, vars } from 'frontend/shared/shared/bridges/UIBridge';

<Div style={{ backgroundColor: vars.box, color: vars.text,
  padding: uiTokens.space.sm, borderRadius: uiTokens.radius.md }}>
  패널 콘텐츠
</Div>
```
