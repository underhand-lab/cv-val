### Wasm 2차 분석 플러그인 계약 및 CLI/service 흐름 설계

- [x] CVVal의 현재 분석 도구 저장 구조와 Rust CLI/service 경계를 확인한다.
- [x] Wasm 입력·출력·저장·격리 계약과 CLI 설치/선택/제외 인터페이스를 정의한다.
- [x] service에서 설치 플러그인 등록 및 활성 CVVal 데이터 즉시 분석 조건을 문서화한다.
- [x] 현재 구현과 제안 계약을 분리해 문서 및 작업 기록을 갱신한다.

- 결과는 플러그인 ID를 키로 한 JSON object로 CVVal 분석 도구 결과 딕셔너리에 저장한다. CLI 기본 분석은 설치/활성 플러그인을 실행하며 `--plugin` allowlist와 `--exclude-plugin` 제외 목록은 상호 배타적으로 정의했다.
- 현재 Rust service는 렌더러가 소유한 `CVValData`를 직접 소유하지 않는다. 즉시 활성화는 service 소유 데이터 세션 또는 버전 지정 snapshot/result IPC가 필요한 설계 경계로 기록했다. 문서 설계만 수행했으며 CLI·service 코드와 공개 실행 계약은 아직 변경하지 않았다.
- 상세 초안: `docs/analysis/wasm-plugin-contract.md`; 아키텍처 문서에서 링크했다. 구현 착수 시 service 데이터 소유권, Wasm 브라우저 런타임, 기존 `IAnalysisTool` 어댑터 및 오류/취소 전파를 연결해야 한다.
