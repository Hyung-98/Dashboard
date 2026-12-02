# 증권 계좌 연동 구현 계획

설계: `docs/superpowers/specs/2026-12-02-broker-sync-design.md` (PR #24)

## 확인한 스펙

### 나무 PLUG
NH 공식 저장소 `PLUG-OpenAPI/nhplug-sdk`, `PLUG-OpenAPI/nhplug-mcp`의 `specs/*.openapi.json` 기준.

- **Base**: `https://api.nhplug.com:8443`. 토큰도 같은 호스트에서 발급한다(운영 전용).
- **토큰**: `POST /oauth2/token`
  - 쿼리: `appkey`, `appsecretkey`, `grant_type=client_credentials`, `scope=oob`
  - 응답: `access_token`, `expires_in`(86400초)
  - **재발급 1회마다 보안 알림 1건이 간다.** 그래서 만료 전까지 캐시를 재사용하고, 401일 때만 다시 발급한다.
- **호출 형식**: 모두 `POST`, 헤더 `authorization: Bearer`. 본문은 `{"Input_0": {...}}`, 응답은 `Output_0`/`Output_1`과 `rsp_cd`/`rsp_msg`.
- **연속조회**: 응답 헤더 `cts`, `cts_flag`(`Y`면 다음 페이지 있음). 다음 요청 헤더에 그대로 넣는다.
- **한도**: 초당 약 5회. 429면 재시도하지 않는다.
- **계좌 목록**: `/n2/acctinfo` → `Output_0[].acct_no`, `acct_type`. 운영에서는 `01`, `02` 계좌만 유효하다.
- **국내 잔고**: `/krstock/inquiry/v1/balance`
  - 요청: `act_no`, `bnc_bse_cd=5`, `ltg_aot_dit_cd=9`, `aet_bse=2`, `qut_dit_cd=UNT`, `aly_qut_cd=1`
  - `Output_0.dca`: 예수금
  - `Output_1[]`: `iem_cd`, `iem_nm`, `itg_bnc_qty`, `phs_pr`(매입가)
- **해외 잔고**: `/gbstock/inquiry/v1/balance`
  - 요청: `act_no`, `qut_iqr_dit_cd=9`, `fc_sec_trd_nat_cd=200`(미국), `cur_cd=USD`, `xns_dit_cd=1`
  - `Output_0.krw_dca`: 원화 예수금. `Output_0.fc_dca`: 외화 예수금
  - `Output_1[]`: `iem_cd`, `iem_nm`, `cns_bse_bnc_qty`, `fc_avg_phs_pr`(USD 평균 매입가), `fc_mkt_dit_cd`

### 토스증권
공식 문서(`developers.tossinvest.com`)와 스펙(`openapi.tossinvest.com`)이 이 세션의 네트워크 정책에 막혀 있다. 공식 스펙을 확인하기 전에는 어댑터를 만들지 않는다. 공유 구조(함수, DB, 화면)는 증권사를 추가할 수 있게 만든다.

## 순서

1. **DB** (마이그레이션 `broker_sync`)
   - `stock_holdings`: `source`, `broker_account`, `synced_at`, 부분 유니크 인덱스, RLS를 기존 패턴(initplan, `TO authenticated`)으로 정리
   - `assets`: `broker_source`, `broker_account`, 부분 유니크 인덱스
   - `broker_sync_runs` (RLS: 본인 SELECT만)
   - `private.broker_token_cache`
   - 서비스 역할 전용 RPC(`public`, SECURITY DEFINER, anon·authenticated의 EXECUTE 회수):
     - `broker_token_get`, `broker_token_put`
     - `broker_apply_sync(p_user, p_broker, p_accounts jsonb)`: 증권사의 보유 종목·예수금을 트랜잭션 하나로 반영하고, 직접 입력 행은 건드리지 않는다.
   - 롤백 DO 블록으로 검증한다.
2. **Edge Function `broker-sync`**
   - 비밀값을 읽고 소유자를 확인한다(`auth.getUser` + `BROKER_OWNER_USER_ID`).
   - `status` / `sync` 두 동작
   - 60초 쿨다운
   - 오류 코드: `not_configured`, `auth_failed`, `rate_limited`, `upstream_error`, `incomplete`, `cooldown`
   - 로그에 민감한 값을 남기지 않는다.
   - 나무 어댑터: 허용 경로 상수와 순수 매핑 함수(테스트 대상)
3. **프론트**
   - `api/broker.ts`, 훅
   - 투자 탭에 동기화 버튼, 마지막 동기화, 예수금 목록, 증권사 표시와 수정 숨김, 중복 안내
   - 예수금 자산은 투자 탭에 둔다(기타 탭에서는 뺀다). 이체의 받는 곳에 포함한다.
4. **테스트**: 매핑 단위 테스트, 허용 경로 테스트, 화면 테스트, SQL 검증
5. **배포**
   - Edge Function을 배포한다.
   - 비밀값은 사용자가 Supabase 대시보드에서 직접 등록한다.
   - `get_advisors`를 확인한다.

## 알려진 한계

- **미국 종목 거래소**: 나무 해외 잔고는 거래소(NAS/NYS/AMS)를 주지 않는다.
  - 기존에 같은 종목에 지정해 둔 거래소가 있으면 유지한다.
  - 없으면 시세 조회 기본값(NAS)을 쓰고, 시세를 못 불러오면 "N종목 제외" 표시로 드러난다.
