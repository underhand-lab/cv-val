# 저장소 아키텍처 및 코드 작성 규칙

## 코드 작성

- 단일 파일은 200줄 이하(Soft Cap)를 유지한다.
- 300줄 이상이 예상되면 파일 분리를 검토한다.
- DTO, Schema, 상수 정의 파일은 예외로 허용한다.
- 파일 분할 시 결합도를 낮추고 역할과 책임을 명확히 분리한다.
- 필요 시 Strategy, Adapter, Interface 등의 패턴을 활용한다.
- 과도한 설명성 주석은 작성하지 않는다.
- 코드 자체가 의도를 설명할 수 있도록 작성한다.

## 분석 기능 소유권

- 여러 실행 환경에서 사용하는 검출기와 결과 타입은 `backend/javascript/packages/cv-val/detectors`에 둔다. 백엔드 검출기에서 프론트엔드 제품 코드(`frontend/shared/apps`)를 참조하지 않는다.
- 기존 분석 파일의 Desktop 캐시와 브라우저 파일 어댑터는 각각 `backend/javascript/packages/cv-val/compat`과 `frontend/shared/packages/cv-val-ui/compat`에 둔다. v3 결과 변환은 `frontend/shared/apps/workspace/results`에 둔다. 원본 v3 관측이 없는 파일의 기존 계산은 `cv-val-ui/compat/tools`에서 관리한다.
- 내장 영상·편집 확장은 해당 패널 구현과 함께 `assets/modules`에 둔다. 패널 구현과 등록은 `assets/modules/ModuleRegistry.ts`에서 관리하고 `AnalysisModule` 계약은 같은 디렉터리의 `types`에 둔다. 영상 모듈의 내장 오버레이는 `assets/modules/OverlayRegistry.ts`에 등록한다.

## 의존성 문서 관리

- 프론트엔드 또는 백엔드 패키지 추가·제거·교체, 런타임 설정 변경, 내부 모듈 또는 플랫폼 간 의존 관계 변경 시 같은 작업에서 [의존성 그래프 문서](dependency-graphs.md)의 해당 그래프와 설명을 갱신한다.

## Rust 백엔드 OS 의존성 정책

- 특정 OS에서만 제공되거나 사용자 시스템의 별도 네이티브 라이브러리 설치를 요구하는 의존성을 Rust 백엔드에 추가하지 않는다. OS 시스템 라이브러리를 직접 링크하는 FFI도 피한다.
- macOS·Windows·Linux에서 공식 지원되는 네이티브 라이브러리는 OS별 산출물을 따로 빌드해 앱에 함께 제공할 수 있을 때만 사용한다.
- OS API와 `cfg` 분기는 플랫폼 어댑터에 두고, 지원 OS마다 동일한 제품 동작을 제공하는 대체 구현을 둔다.
- 의존성을 추가·교체하기 전에 지원 OS와 아키텍처, 시스템 빌드 도구, 런타임 파일, 가속 제공자 조건을 확인한다. 불가피한 예외나 기존 위반은 이유·대안·영향을 작업 기록에 남긴다. 의존성 변경은 사용자 승인 후 수행한다.
