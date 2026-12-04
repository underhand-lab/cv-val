# Rust CLI 플러그인 명령 구현

## Goal

- Rust CLI에서 Wasm 플러그인을 설치·조회·제거하고 분석 시 실행 목록을 선택하거나 제외할 수 있게 한다.

## Plan

- [x] 기존 모델 명령, 설치 저장소, CLI 인자 파서 구조를 확인한다.
- [x] `plugins` 조회와 `--add-plugin`, `--remove-plugin` 명령 및 매니페스트 검증을 구현한다.
- [x] 설치본을 안전하게 교체하고 무결성 실패 시 기존 설치 상태를 보존한다.
- [x] 분석 명령에 반복 `--plugin` 및 `--exclude-plugin` 인자를 추가하고 상호 배타성을 검증한다.
- [x] target/입력 스키마 비호환·미설치 ID는 1차 추론 전에 오류로 반환한다.
- [x] CLI 도움말 및 문서를 실제 명령 동작에 맞춘다.

## Progress

- 제안 CLI 형태는 [Wasm 플러그인 계약](../../../docs/analysis/wasm-plugin-contract.md)에 있다.
- 실제 CLI는 `cv-val <command>`를 직접 파싱하고 `store_root()`가 `~/.cv-val/models` 또는 `CV_VAL_MODEL_STORE`를 사용한다. 플러그인 저장소는 모델 저장소 하위 `plugins/`로 분리하되 같은 루트 환경 변수에 종속시키는 것이 자연스럽다.
- 모델 설치는 lock, nonce 디렉터리, 검증 후 index 원자 교체 및 이전 버전 회수 패턴을 제공한다. 플러그인 설치도 이 패턴을 재사용하거나 `store_models`의 package-specific 경계를 추출하는 방식으로 구현한다.
- CLI parser는 현재 단일 값만 지원하므로 반복 가능한 `--plugin`/`--exclude-plugin`은 별도 벡터 필드로 파싱해야 한다. service는 JSONL operation dispatch를 사용하므로 CLI 플래그와 별도 service operation이 필요하다.
- `plugin_store`는 lock, staging directory, 콘텐츠 검증 뒤 index rename, lease marker를 사용한다. 교체/삭제 중 실행 중인 모듈 파일은 lease가 끝날 때 회수한다.
- CLI `plugins` 명령은 조회, `--add-plugin <directory-or-zip>`, `--remove-plugin <id>`를 제공한다. analyze의 반복 선택자는 plugin ID이다.
- `cargo run --offline --manifest-path backend/rust/native/Cargo.toml --bin cvval-cli -- plugins --json`가 빈 저장소 응답을 반환했다.

## Decisions

- 기본 실행 집합은 설치·활성 상태이며 결과 target과 입력 스키마가 호환되는 플러그인이다.
- `--plugin`과 `--exclude-plugin`을 한 요청에서 함께 사용하지 않는다.

## Pending

- 구현 범위에서 설치 플러그인은 기본 활성 상태다. target/schema 호환 플러그인만 기본 실행하고 비호환 설치본은 건너뛴다. 명시한 `--plugin`이 비호환이면 추론 전에 오류다.
- 플러그인 Wasm은 별도 no-import runtime을 사용하고 기존 모델 Wasm host의 파일/네트워크 함수는 노출하지 않는다.

## Issues

- 없음.

## Change Log

- 2026-12-03 — 작업 정의.
- 2026-12-03 — CLI 설치 저장소, 명령, 선택 옵션 및 선행 호환성 검증 구현.
