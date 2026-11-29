# 테마와 토큰

[variables.ts](../../@shared/components/ui-brick/variables.ts)는 테마별 `vars`, 공용 `uiTokens`, 전역 스타일을 정의합니다. 색이나 반복되는 시각 값이 필요하면 기존 토큰을 먼저 확인합니다.

## 테마 색상

| 토큰 | 라이트 | 다크 | 용도 |
| --- | --- | --- | --- |
| `primary` | `#6799fa` | `#6799fa` | 주요 동작과 강조 |
| `secondary` | `rgb(28, 36, 74)` | `rgb(28, 36, 74)` | 내비게이션 배경 |
| `navText` | `#c6cbdc` | `#c6cbdc` | 내비게이션 텍스트 |
| `background` | `#ccc` | `#101010` | 앱 배경 |
| `surface` | `#f8f8f8` | `#313131` | 표면과 경계 |
| `box` | `#f0f0f0` | `#212121` | 패널과 카드 |
| `text` | `#1c244a` | `#ddd` | 일반 텍스트 |
| `font` | `'Default', Arial, sans-serif` | `'Default', Arial, sans-serif` | 기본 글꼴과 대체 순서 |

## 공용 값

| 그룹 | 현재 값 또는 역할 |
| --- | --- |
| `fontSize` | `compact` 12, `mobile` 14, `body` 15, `control` 16, `heading` 20 |
| `space` | `xxs` 2, `xs` 4, `sm` 8, `md` 10, `lg` 16, `xl` 20 |
| `radius` | `sm` 5, `md` 10 |
| `button` | 글자·호버 색, 그림자, 전환, 비활성 불투명도, 포커스 윤곽선 |
| `update`, `glass`, `checkbox` | 업데이트 버튼, 유리 효과, 스위치 컨트롤의 공용 값 |

숫자 크기는 React 스타일에서 px로 적용됩니다. CSS 문자열로 조합할 때는 단위를 붙입니다.

## 테마 변경 흐름

1. `getSystemTheme()`은 저장된 테마를 먼저 사용하고, 저장값이 없으면 시스템의 다크 모드 설정을 확인합니다. 기본값은 라이트입니다.
2. [main.tsx](../../src/main.tsx)에서 `installDocumentStyles()`를 호출해 전역 규칙과 `--cv-*` 테마 값을 등록합니다.
3. 설정에서 테마를 바꾸면 `setThemeMode()`가 `vars`, 저장값과 문서의 테마 값을 갱신합니다. [AppPage](../../@apps/pages/AppPage.tsx)의 상태 변경으로 화면이 다시 렌더링됩니다.
4. 사용자가 선택한 글꼴은 저장되며 테마 전환 후에도 다시 적용됩니다.

```tsx
import { Div, uiTokens, vars } from '@shared/bridges/UIBridge';

<Div style={{
  backgroundColor: vars.box,
  color: vars.text,
  padding: uiTokens.space.sm,
  borderRadius: uiTokens.radius.md,
}}>
  패널 콘텐츠
</Div>
```

[디자인 시스템 개요](README.md)
