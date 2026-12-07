# Windows 패키지 CLI 모델 파일 크기 오류 분석

## Goal

- 패키지 CLI의 ball 분석에서 발생한 모델 자산 크기 오류를 설명한다.

## Plan

- [x] 실패 메시지와 네이티브 무결성 검증 코드 대조
- [x] 체크아웃 줄바꿈 변환 가설을 임시 디렉터리에서 확인
- [x] 확인 결과와 실제 러너 검증 한계를 기록

## Progress

- Rust의 오류 문구는 실제 파일 읽기 크기가 manifest의 선언 크기를 초과할 때 발생한다.
- 로컬 ball 모델 스키마는 294바이트이며 manifest의 SHA-256과 일치한다. `git -c core.autocrlf=true checkout-index`로 임시 체크아웃하면 CRLF가 적용되어 295바이트가 된다. 로컬 pose 모델도 1198바이트에서 1258바이트로 늘어나는 것을 확인했다.

## Decisions

- 원인 분석만 수행했다. 수정 시 모델 패키지 파일의 Git 줄바꿈 변환을 막아 manifest가 가리키는 바이트를 보존할 수 있다.

## Pending

- Windows 러너의 실제 패키지 파일과 Git 설정 값은 제공된 출력에 없어 직접 대조하지 못했다.

## Issues

- 없음

## Change Log

- 2026-12-07 — 분석 및 로컬 체크아웃 재현 완료
