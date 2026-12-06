# 프론트엔드 디자인 시스템

이 문서는 웹, Electron, Capacitor가 공유하는 React UI의 구현 기준입니다. 제품 전반에 적용할 설계 원칙은 [저장소 공통 디자인 기준](../../../docs/design-system/README.md)을 따릅니다. CLI는 이 UI 가이드 범위에 포함되지 않습니다.

| 문서 | 내용 |
| --- | --- |
| [테마와 토큰](tokens.md) | 색상, 글꼴, 간격, 모서리, 테마 적용 방식 |
| [공용 컨트롤](controls.md) | 버튼, 입력, 선택, 팝업과 상태별 지침 |
| [작업 공간과 데이터](workspace.md) | 패널, 탭, 분할, 재생, 표와 그래프 |
| [Polo UI](polo.md) | 프론트엔드 작업 공간, 재생 영역, 모듈 전환 구현 가이드 |
| [접근성 및 운영](accessibility.md) | UI 접근성 목표, 확인된 공백, 검증과 변경 절차 |

현재 구현은 링크한 소스에서 확인한 동작과 값이며, 구현이 바뀌면 문서도 함께 갱신합니다. 권장 사항은 현재 화면에 이미 적용됐다는 뜻이 아닙니다. 문서 작성만으로 접근성 적합성이나 모든 플랫폼의 동작을 보증하지 않습니다.

공용 진입점은 [UIBridge](../../shared/shared/bridges/UIBridge.ts), 토큰 원본은 [variables.ts](../../shared/shared/components/ui-brick/variables.ts)입니다. 플랫폼과 기능별로 별도 스타일도 있으므로 토큰 표 하나로 모든 화면을 설명하지는 않습니다.
