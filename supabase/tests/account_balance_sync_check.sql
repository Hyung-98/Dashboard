-- 계좌·카드 잔액 자동 계산 검증 (운영 DB에서도 안전하게 실행 가능)
-- 테스트 사용자·자산·거래를 넣고 확인한 뒤, 마지막에 RAISE EXCEPTION으로 전부 롤백한다.
-- 통과하면 'ACCOUNT_BALANCE_SYNC_CHECK_PASSED' 오류로 끝난다. 다른 메시지면 실패다.
-- 주의: process_* 함수는 모든 사용자를 대상으로 돌지만, 블록 전체가 롤백되므로 남는 것이 없다.
DO $check$
DECLARE
  uid UUID := gen_random_uuid();
  cat UUID;
  acc UUID;
  card UUID;
  man UUID;
  n INTEGER;
  v_balance NUMERIC;
  v_pending INTEGER;
  v_next_date DATE;
  v_next_amount NUMERIC;
  t_amount NUMERIC;
  t_memo TEXT;
  exp_total NUMERIC;
  today DATE := (now() AT TIME ZONE 'Asia/Seoul')::date;
BEGIN
  INSERT INTO auth.users (id, aud, role, email) VALUES (uid, 'authenticated', 'authenticated', uid || '@balance-check.invalid');
  INSERT INTO public.categories (name, type, user_id) VALUES ('잔액검증', 'expense', uid) RETURNING id INTO cat;

  -- 계좌: 10/31 기준 1,000,000원 / 카드: 10/31 기준 갚을 돈 0원, 14일 결제, 전월 1일~말일 이용 / 직접 입력 자산
  INSERT INTO public.assets (user_id, name, amount, updated_at, kind)
  VALUES (uid, '검증통장', 1000000, DATE '2026-10-31', 'account') RETURNING id INTO acc;
  INSERT INTO public.assets (user_id, name, amount, updated_at, kind, pay_account_id, billing_day, cycle_end_day, cycle_end_month_offset)
  VALUES (uid, '검증카드', 0, DATE '2026-10-31', 'card', acc, 14, 0, 1) RETURNING id INTO card;
  INSERT INTO public.assets (user_id, name, amount, updated_at)
  VALUES (uid, '보증금', 5000, DATE '2026-10-31') RETURNING id INTO man;

  -- 카드 사용 (11월 150,000 + 12월 30,000), 계좌 지출·수입, 기준일 당일 지출(반영 안 됨)
  INSERT INTO public.expenses (user_id, category_id, amount, occurred_at, asset_id) VALUES
    (uid, cat, 100000, DATE '2026-11-03', card),
    (uid, cat,  50000, DATE '2026-11-20', card),
    (uid, cat,  30000, DATE '2026-12-01', card),
    (uid, cat,  20000, DATE '2026-11-05', acc),
    (uid, cat,  99999, DATE '2026-10-31', acc);
  INSERT INTO public.incomes (user_id, category_id, amount, occurred_at, asset_id)
  VALUES (uid, cat, 500000, DATE '2026-11-25', acc);

  SELECT sum(amount) INTO exp_total FROM public.expenses WHERE user_id = uid;

  -- 카드 사용 시점에는 계좌 잔액이 줄지 않는다
  SELECT balance INTO v_balance FROM public.asset_balances WHERE asset_id = acc;
  IF v_balance <> 1480000 THEN RAISE EXCEPTION 'account before payment: %', v_balance; END IF;
  SELECT balance, pending_count INTO v_balance, v_pending FROM public.asset_balances WHERE asset_id = card;
  IF v_balance <> 180000 OR v_pending <> 3 THEN RAISE EXCEPTION 'card before payment: % / %', v_balance, v_pending; END IF;

  -- 11/14 결제일(이용 기간 ~10/31)은 낼 돈이 0이라 이체 없음, 결제일 전날에도 없음
  PERFORM private.process_card_payments(DATE '2026-12-13');
  SELECT count(*) INTO n FROM public.transfers WHERE to_asset_id = card;
  IF n <> 0 THEN RAISE EXCEPTION 'transfers before billing day: %', n; END IF;

  -- 결제일: 11월 이용분 150,000원 이체, 두 번 실행해도 1건
  PERFORM private.process_card_payments(DATE '2026-12-14');
  PERFORM private.process_card_payments(DATE '2026-12-14');
  PERFORM private.process_card_payments(DATE '2026-12-15');
  SELECT count(*) INTO n FROM public.transfers WHERE to_asset_id = card;
  IF n <> 1 THEN RAISE EXCEPTION 'card_auto transfer count: %', n; END IF;
  SELECT amount, memo INTO t_amount, t_memo FROM public.transfers WHERE to_asset_id = card;
  IF t_amount <> 150000 OR t_memo <> '검증카드 12월 카드 대금' THEN RAISE EXCEPTION 'transfer: % / %', t_amount, t_memo; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.transfers WHERE to_asset_id = card AND from_asset_id = acc AND occurred_at = DATE '2026-12-14' AND source = 'card_auto') THEN
    RAISE EXCEPTION 'transfer fields';
  END IF;

  -- 이체 뒤 잔액: 계좌 1,000,000 + 500,000 − 20,000 − 150,000, 카드 180,000 − 150,000
  SELECT balance INTO v_balance FROM public.asset_balances WHERE asset_id = acc;
  IF v_balance <> 1330000 THEN RAISE EXCEPTION 'account after payment: %', v_balance; END IF;
  SELECT balance INTO v_balance FROM public.asset_balances WHERE asset_id = card;
  IF v_balance <> 30000 THEN RAISE EXCEPTION 'card after payment: %', v_balance; END IF;
  SELECT balance, pending_count, next_billing_date INTO v_balance, v_pending, v_next_date FROM public.asset_balances WHERE asset_id = man;
  IF v_balance <> 5000 OR v_pending <> 0 OR v_next_date IS NOT NULL THEN RAISE EXCEPTION 'manual: % / % / %', v_balance, v_pending, v_next_date; END IF;

  -- 다음 결제 예정 (오늘이 2026-12-14 이전일 때만: 12/14, 11월 이용분 150,000)
  IF today < DATE '2026-12-14' THEN
    SELECT next_billing_date, next_billing_amount INTO v_next_date, v_next_amount FROM public.asset_balances WHERE asset_id = card;
    IF v_next_date <> DATE '2026-12-14' OR v_next_amount <> 150000 THEN
      RAISE EXCEPTION 'next billing: % / %', v_next_date, v_next_amount;
    END IF;
  END IF;

  -- 이체는 지출 통계에 잡히지 않는다
  IF (SELECT sum(amount) FROM public.expenses WHERE user_id = uid) <> exp_total THEN
    RAISE EXCEPTION 'expenses changed by transfers';
  END IF;

  -- 실제 잔액 맞추기 후에는 그 이전 결제일을 다시 처리하지 않는다
  UPDATE public.assets SET amount = 40000, updated_at = DATE '2026-12-20' WHERE id = card;
  PERFORM private.process_card_payments(DATE '2026-12-31');
  SELECT count(*) INTO n FROM public.transfers WHERE to_asset_id = card;
  IF n <> 1 THEN RAISE EXCEPTION 'reprocessed after reconcile: %', n; END IF;
  -- 기준일(12/20)이 이용 기간 종료일(12/31)보다 이르므로 1/14에는 기준 잔액 + 12/21~12/31 사용분
  INSERT INTO public.expenses (user_id, category_id, amount, occurred_at, asset_id) VALUES
    (uid, cat, 7000, DATE '2026-12-28', card),
    (uid, cat, 3000, DATE '2027-01-02', card);
  PERFORM private.process_card_payments(DATE '2027-01-14');
  SELECT amount INTO t_amount FROM public.transfers WHERE to_asset_id = card AND occurred_at = DATE '2027-01-14';
  IF t_amount IS DISTINCT FROM 47000 THEN RAISE EXCEPTION 'january payment: %', t_amount; END IF;

  -- 반복 지출 복사본에 결제 수단이 따라간다
  INSERT INTO public.expenses (user_id, category_id, amount, occurred_at, asset_id, recurrence_frequency, recurrence_interval)
  VALUES (uid, cat, 11000, DATE '2026-09-10', card, 'monthly', 1);
  INSERT INTO public.incomes (user_id, category_id, amount, occurred_at, asset_id, recurrence_frequency, recurrence_interval)
  VALUES (uid, cat, 22000, DATE '2026-09-10', acc, 'monthly', 1);
  PERFORM private.process_recurring_transactions(DATE '2026-10-10');
  IF NOT EXISTS (SELECT 1 FROM public.expenses WHERE user_id = uid AND occurred_at = DATE '2026-10-10' AND amount = 11000 AND asset_id = card AND recurrence_frequency IS NULL) THEN
    RAISE EXCEPTION 'recurring expense asset_id not copied';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.incomes WHERE user_id = uid AND occurred_at = DATE '2026-10-10' AND amount = 22000 AND asset_id = acc AND recurrence_frequency IS NULL) THEN
    RAISE EXCEPTION 'recurring income asset_id not copied';
  END IF;

  -- 제약: 같은 달 이용 기간이 결제일 이후에 끝나는 카드, 카드 컬럼이 있는 계좌는 거부
  BEGIN
    INSERT INTO public.assets (user_id, name, amount, kind, billing_day, cycle_end_day, cycle_end_month_offset)
    VALUES (uid, '잘못된카드', 0, 'card', 14, 0, 0);
    RAISE EXCEPTION 'invalid card accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO public.assets (user_id, name, amount, kind, billing_day) VALUES (uid, '잘못된계좌', 0, 'account', 14);
    RAISE EXCEPTION 'account with card fields accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  -- 결제 계좌 삭제 → 카드의 결제 계좌는 비고, 그 계좌의 이체는 함께 삭제, 지출의 asset_id는 NULL
  DELETE FROM public.assets WHERE id = acc;
  IF (SELECT pay_account_id FROM public.assets WHERE id = card) IS NOT NULL THEN RAISE EXCEPTION 'pay_account_id not cleared'; END IF;
  SELECT count(*) INTO n FROM public.transfers WHERE from_asset_id = acc OR to_asset_id = acc;
  IF n <> 0 THEN RAISE EXCEPTION 'transfers not cascaded: %', n; END IF;
  IF EXISTS (SELECT 1 FROM public.expenses WHERE asset_id = acc) THEN RAISE EXCEPTION 'expenses.asset_id not cleared'; END IF;

  RAISE EXCEPTION 'ACCOUNT_BALANCE_SYNC_CHECK_PASSED';
END;
$check$;
