# Panel layout

독립 React 패널 레이아웃. 저장소 루트에서 `npx vite build --config frontend/shared/packages/panel-layout/vite.config.ts && npx tsc -p frontend/shared/packages/panel-layout/tsconfig.build.json`으로 빌드한 뒤 이 디렉터리를 패키지로 설치한다. React 19, React DOM 19, react-resizable-panels 4.27 이상 4.x가 필요하다.

```tsx
import { GenericPanelLayout } from '@underland-lab/panel-layout';
import '@underland-lab/panel-layout/style.css';

<GenericPanelLayout
  items={items}
  renderItem={(item) => <div>{item.title}</div>}
  onReorderItems={setItems}
  controlLabels={{ close: '닫기', add: '추가' }}
  resizeLocked={popupOpen}
  style={{ '--panel-background': '#101010', '--panel-text': '#eee' } as React.CSSProperties}
/>
```

컨테이너에 명시적인 높이가 필요하다. CSS 변수 `--panel-background`, `--panel-surface`, `--panel-box`, `--panel-text`, `--panel-primary`, `--panel-font`로 기본 스타일을 바꾼다. `renderTabLabel`, `renderItem`, `onAddItem`, `onRemoveItem`으로 콘텐츠와 동작을 연결한다. `resizeLocked`는 팝업을 포함한 호스트 상태가 분할 조작을 차단해야 할 때 사용한다.

저장은 호스트 책임이다. `onLayoutChangeEnd`의 런타임 레이아웃을 호스트의 직렬화 형식으로 저장하고 `layout`으로 복원한다. 항목의 `id` 또는 `uuid`는 세션 간 안정적이어야 하며, 없으면 임시 ID가 생성된다. 복원 형식의 `panelTypes`는 호스트가 관리한다. 모바일 터치 드래그는 호스트에서 `mobile-drag-drop` 폴리필을 초기화해야 한다. 앱 전체에 영향을 주므로 이 패키지는 자동 설치하지 않는다. 키보드로 탭 이동은 현재 지원하지 않는다.
