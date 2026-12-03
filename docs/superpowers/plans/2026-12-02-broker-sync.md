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
공식 문서 기준: `developers.tossinvest.com/llms.txt`가 안내하는 `openapi.tossinvest.com/openapi-docs/`의 `latest/openapi.json`(v1.2.32), `overview.md`, `faq.md` (2026-12-02 확인).

- **Base**: `https://openapi.tossinvest.com`
- **토큰**: `POST /oauth2/token`
  - 본문: `application/x-www-form-urlencoded`. 필드는 `grant_type=client_credentials`, `client_id`, `client_secret`.
  - 응답: OAuth2 표준 형식(`access_token`, `token_type=Bearer`, `expires_in`(예시 86400초)). refresh token은 없다.
  - **클라이언트당 유효한 토큰은 1개다.** 새로 발급하면 이전 토큰이 즉시 무효가 되고, 그 토큰으로 부르면 `401 token-revoked`가 온다.
  - 그래서 `broker_token_*` RPC로 캐시를 재사용하고, 401일 때만 한 번 다시 발급한다.
- **공통**
  - 헤더: `Authorization: Bearer`. 계좌·자산·주문 API에는 `X-Tossinvest-Account: {accountSeq}`도 넣는다.
  - 성공 응답: `{ "result": ... }`
  - 오류 응답: `{ "error": { "code", "message", "requestId", "data" } }`. 우리는 `code`만 본다.
- **계좌 목록**: `GET /api/v1/accounts` → `result[]`에 `accountNo`, `accountSeq`(정수), `accountType`
  - 지금은 종합매매(`BROKERAGE`)만 반환한다.
- **보유 종목**: `GET /api/v1/holdings` (계좌 헤더 필요)
  - `result.items[]`: `symbol`, `name`, `marketCountry`(`KR`·`US`), `currency`(`KRW`·`USD`), `quantity`, `averagePurchasePrice`
  - 금액·수량은 문자열 decimal이다.
  - **평균 매입가는 거래 통화 기준**이라 미국 종목은 USD다(우리 저장 규칙과 같다).
  - **페이지네이션이 없다**(전체를 한 번에 준다). 거래소(NASDAQ/NYSE) 필드도 없다.
- **예수금**: 토스 Open API에는 '예수금' 엔드포인트가 따로 없다.
  - `GET /api/v1/buying-power?currency=KRW|USD`의 `result.cashBuyingPower`(현금 기반 매수 가능 금액, 미수 미발생 기준)를 예수금으로 쓴다.
  - 외화의 원화 환산값은 주지 않는다.
- **환율**: `GET /api/v1/exchange-rate?baseCurrency=USD&quoteCurrency=KRW` → `result.midRate`(매매기준율, 1분 갱신)
  - 달러 예수금을 원화로 바꿀 때 쓴다. 받지 못하면 달러 예수금은 빼고 `usd_cash_omitted`로 알린다.
- **한도**(클라이언트 × 그룹, 초당)
  - `AUTH` 5회, `ACCOUNT` 1회, `ASSET` 5회
  - `ORDER_INFO`(매수 가능 금액) 6회. 09:00~09:10에는 3회.
  - `MARKET_INFO`(환율) 3회
  - 일일 한도는 문서에 없다.
  - 호출을 순서대로 400ms씩 띄워 부르고, 429는 재시도하지 않는다.
- **권한·IP**
  - 키에 조회 전용 권한(scope)을 거는 기능은 문서에 없다(`scopes: {}`). 그래서 코드의 허용 경로 상수로만 막는다.
  - **허용 IP 등록이 필수다.** WTS 설정 > Open API > 허용 IP 관리에 등록하며, 목록에 없는 IP에서 부르면 403이 온다.
    - 조회는 `ip-not-allowed`, 토큰 발급은 OAuth2 `access_denied`로 온다. 우리는 둘 다 `ip_not_allowed` 코드로 알린다.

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
   - 오류 코드: `not_configured`, `auth_failed`, `ip_not_allowed`(토스), `rate_limited`, `upstream_error`, `incomplete`, `cooldown`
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

### 토스
- **허용 IP와 Edge Function**
  - 토스는 허용 IP 등록이 필수다.
  - 토스 FAQ도 서버리스처럼 매번 공인 IP가 바뀌는 환경에서는 차단된다고 적고 있다.
  - Supabase Edge Function은 고정 송신 IP가 없다(Supabase 문서). 실제로 첫 동기화가 `ip_not_allowed`로 실패했다.
  - **해결: 고정 IP 프록시(Fixie) 경유**
    - 비밀값 `TOSS_PROXY_URL`(예: `http://아이디:비밀번호@xxx.usefixie.com:80`)이 있으면 토스 호출만 `Deno.createHttpClient({ proxy })`로 그 프록시를 거친다. 나무는 IP 제한이 없어 바로 부른다.
    - 토스 허용 IP에는 Fixie 대시보드에 나오는 고정 IP 2개를 등록한다.
    - HTTPS는 CONNECT 터널로 끝까지 암호화되므로 프록시 업체는 키·토큰·잔고를 볼 수 없다. 프록시 주소(비밀번호 포함)는 비밀값에만 두고 로그에 남기지 않는다.
    - 런타임이 `Deno.createHttpClient`를 지원하지 않으면 바로 부르지 않고 `upstream_error`로 실패한다.
- **예수금 = 매수 가능 금액**
  - 토스는 예수금을 따로 주지 않는다. 그래서 현금 기반 매수 가능 금액을 쓴다.
  - 미체결 매수 주문에 묶인 돈은 빠지므로 앱의 예수금과 다를 수 있다.
- **달러 예수금**: 토스 환율 API의 매매기준율로 원화 환산한다. 실제 환전 시 적용되는 환율과 다르다.
- **미국 종목 거래소**: 나무와 같다. 보유 종목 응답에 거래소가 없어, 기존에 지정된 값이 있으면 유지하고 없으면 시세 조회 기본값을 쓴다.
- **계좌**: 종합매매 계좌만 가져온다. 연금저축 등은 API가 지금 주지 않는다.
- **시장**: 국내·미국 외 시장 종목은 담을 곳이 없어 건너뛰고 `other_market_skipped`로 알린다.
- **토큰 충돌**: 같은 `client_id`로 다른 곳(예: 로컬 스크립트, MCP)에서 토큰을 발급하면 캐시된 토큰이 무효가 된다.
  - 다음 동기화에서 401을 받고 한 번 다시 발급하므로 동작은 하지만, 서로를 계속 무효화한다. 이 키는 대시보드 전용으로 쓰는 게 좋다.

