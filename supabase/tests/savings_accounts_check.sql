-- 저축 계좌·저축 목표 연결 검증 (운영 DB에서도 안전하게 실행 가능)
-- 테스트 행을 넣고 확인한 뒤, 마지막에 RAISE EXCEPTION으로 전부 롤백한다.
-- 통과하면 'SAVINGS_ACCOUNTS_CHECK_PASSED' 오류로 끝난다. 다른 메시지면 실패다.
DO $check$
DECLARE
  uid UUID := gen_random_uuid();
  cat UUID;
  acc UUID;
  sav UUID;
  goal UUID;
  v_balance NUMERIC;
  rejected BOOLEAN;
BEGIN
  INSERT INTO auth.users (id, aud, role, email) VALUES (uid, 'authenticated', 'authenticated', uid || '@savings-check.invalid');
  INSERT INTO public.categories (name, type, user_id) VALUES ('저축검증', 'expense', uid) RETURNING id INTO cat;
  INSERT INTO public.savings_goals (user_id, name, target_amount) VALUES (uid, '여행', 3000000) RETURNING id INTO goal;

  INSERT INTO public.assets (user_id, name, amount, updated_at, kind)
  VALUES (uid, '생활비통장', 500000, DATE '2026-10-31', 'account') RETURNING id INTO acc;
  INSERT INTO public.assets (user_id, name, amount, updated_at, kind, savings_goal_id)
  VALUES (uid, '여행적금', 1000000, DATE '2026-10-31', 'savings', goal) RETURNING id INTO sav;

  -- 저축 계좌를 지출 결제 수단으로 넣으면 거부
  rejected := false;
  BEGIN
    INSERT INTO public.expenses (user_id, category_id, amount, occurred_at, asset_id) VALUES (uid, cat, 1000, DATE '2026-11-02', sav);
  EXCEPTION WHEN check_violation THEN rejected := true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'savings expense accepted'; END IF;

  -- 기존 지출을 저축 계좌로 바꿔도 거부
  INSERT INTO public.expenses (user_id, category_id, amount, occurred_at, asset_id) VALUES (uid, cat, 2000, DATE '2026-11-02', acc);
  rejected := false;
  BEGIN
    UPDATE public.expenses SET asset_id = sav WHERE user_id = uid AND amount = 2000;
  EXCEPTION WHEN check_violation THEN rejected := true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'savings expense update accepted'; END IF;

  -- 적금 납입(이체로 넣기), 이자(수입), 저축에서 꺼냄(이체로 빼기)
  INSERT INTO public.transfers (user_id, from_asset_id, to_asset_id, amount, occurred_at, memo)
  VALUES (uid, acc, sav, 300000, DATE '2026-11-10', '적금 납입');
  INSERT INTO public.incomes (user_id, category_id, amount, occurred_at, asset_id)
  VALUES (uid, cat, 5000, DATE '2026-11-30', sav);
  INSERT INTO public.transfers (user_id, from_asset_id, to_asset_id, amount, occurred_at, memo)
  VALUES (uid, sav, acc, 100000, DATE '2026-12-01', '급한 돈');

  SELECT balance INTO v_balance FROM public.asset_balances WHERE asset_id = sav;
  IF v_balance <> 1205000 THEN RAISE EXCEPTION 'savings balance: %', v_balance; END IF;
  SELECT balance INTO v_balance FROM public.asset_balances WHERE asset_id = acc;
  IF v_balance <> 500000 - 2000 - 300000 + 100000 THEN RAISE EXCEPTION 'account balance: %', v_balance; END IF;

  -- 입출금 계좌에 목표를 연결하면 거부
  rejected := false;
  BEGIN
    UPDATE public.assets SET savings_goal_id = goal WHERE id = acc;
  EXCEPTION WHEN check_violation THEN rejected := true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'goal on spending account accepted'; END IF;

  -- 저축 계좌는 카드 결제 계좌가 될 수 없다 (자동 결제 크론이 account만 대상)
  INSERT INTO public.assets (user_id, name, amount, updated_at, kind, pay_account_id, billing_day, cycle_end_day, cycle_end_month_offset)
  VALUES (uid, '검증카드', 0, DATE '2026-10-31', 'card', sav, 14, 0, 1);
  INSERT INTO public.expenses (user_id, category_id, amount, occurred_at, asset_id)
  SELECT uid, cat, 7000, DATE '2026-11-05', id FROM public.assets WHERE user_id = uid AND name = '검증카드';
  PERFORM private.process_card_payments(DATE '2026-12-14');
  IF EXISTS (SELECT 1 FROM public.transfers WHERE from_asset_id = sav AND source = 'card_auto') THEN
    RAISE EXCEPTION 'card paid from savings';
  END IF;

  -- 반복 지출 원본의 계좌가 저축으로 바뀌면 복사본은 결제 수단 없이 만든다 (크론이 멈추지 않는다)
  INSERT INTO public.expenses (user_id, category_id, amount, occurred_at, asset_id, recurrence_frequency, recurrence_interval)
  VALUES (uid, cat, 11000, DATE '2026-09-10', acc, 'monthly', 1);
  UPDATE public.assets SET kind = 'savings' WHERE id = acc;
  PERFORM private.process_recurring_transactions(DATE '2026-10-10');
  IF NOT EXISTS (SELECT 1 FROM public.expenses WHERE user_id = uid AND occurred_at = DATE '2026-10-10' AND amount = 11000 AND asset_id IS NULL) THEN
    RAISE EXCEPTION 'recurring copy from savings not nulled';
  END IF;
  -- 과거에 연결된 지출은 그대로 남는다
  IF NOT EXISTS (SELECT 1 FROM public.expenses WHERE user_id = uid AND amount = 2000 AND asset_id = acc) THEN
    RAISE EXCEPTION 'past expense changed';
  END IF;

  -- 목표를 지우면 연결이 풀린다
  DELETE FROM public.savings_goals WHERE id = goal;
  IF (SELECT savings_goal_id FROM public.assets WHERE id = sav) IS NOT NULL THEN RAISE EXCEPTION 'goal link not cleared'; END IF;

  RAISE EXCEPTION 'SAVINGS_ACCOUNTS_CHECK_PASSED';
END;
$check$;
