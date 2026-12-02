# 계좌·카드 잔액 자동 계산 구현 계획

설계: `docs/superpowers/specs/2026-12-02-account-balance-sync-design.md` (PR #20)

## 순서와 산출물

1. **데이터** — 마이그레이션 `account_balance_schema`
   - `assets`: `kind`, `pay_account_id`, `billing_day`, `cycle_end_day`, `cycle_end_month_offset` + CHECK
     - 카드가 아니면 카드 컬럼은 모두 NULL, 카드면 결제일·이용 기간이 모두 있어야 함
     - `cycle_end_month_offset = 0`이면 `cycle_end_day`는 1 ~ 결제일−1 (이용 기간이 결제일 전에 끝나야 함)
   - `expenses.asset_id`, `incomes.asset_id` (`ON DELETE SET NULL`)
   - `transfers` 테이블, RLS(기존 패턴 + 양쪽 자산이 본인 것인지 확인), FK 인덱스, `card_auto` 부분 유니크 인덱스
2. **잔액 뷰** — 마이그레이션 `asset_balances_view`
   - `public.asset_balances` (`security_invoker = true`): `asset_id`, `kind`, `balance`, `pending_count`, `next_billing_date`, `next_billing_amount`
   - 합계는 `occurred_at > updated_at`이고 자산 주인과 같은 `user_id`인 행만
3. **카드 자동 결제 크론** — 마이그레이션 `card_payments_and_recurring_asset`
   - `private.process_card_payments(p_today)`: 기준일 이후 ~ 오늘의 결제일 중 `card_auto` 이체가 없는 날마다
     `금액 = 기준 잔액 + (기준일, 종료일] 카드 지출·카드에서 나간 이체 − (기준일, 결제일) 카드로 들어온 이체`, 0 이하면 건너뜀
   - `ON CONFLICT DO NOTHING`으로 중복 실행에도 1건
   - cron `6 15 * * *` (00:06 KST)
4. **반복 거래** — 같은 마이그레이션에서 `process_recurring_transactions`를 `20261202070824` 정의 기준으로 CREATE OR REPLACE, INSERT에 `asset_id` 추가
5. **검증 스크립트** — `supabase/tests/account_balance_sync_check.sql`: 테스트 사용자·자산·거래를 넣고 assert 후 `RAISE EXCEPTION`으로 전부 롤백
6. **프론트 공통**
   - `src/lib/cardCycle.ts` (+ 테스트): 결제일·이용 기간 계산 (말일, 2월, 31일)
   - 타입(`database.ts`, `domain.ts`), `api/assets.ts`(잔액·이체), `queryKeys`/hooks 무효화 범위
     - 지출·수입·이체·자산 변경 → `assetBalances`, `transfers` 무효화
7. **자산 화면** — 종류 선택 폼, 계산된 잔액 열·보조 문구, "실제 잔액 맞추기" 모달, 이체 모달·최근 이체 20건, 요약 문장
8. **지출·수입 폼/표** — "결제 수단"/"입금 계좌" 선택과 열 (계좌·카드 자산이 있을 때만)
9. **대시보드** — 자산 합계·구성에 `asset_balances` 사용, 카드 빚은 합계에서 빼고 구성에서 제외
10. **데이터 내보내기** — `transfers` CSV, 지출·수입 CSV에 계좌 이름 열

## 검증
- `npm run test:run`, `npx tsc -b --noEmit`, `npm run lint`, `npm run build`
- 운영 DB: 검증 DO 블록(롤백), `get_advisors` security/performance, 마이그레이션 파일 md5 = `schema_migrations.statements` md5
