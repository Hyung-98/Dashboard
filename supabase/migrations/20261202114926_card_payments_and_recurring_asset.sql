-- 카드 결제일 자동 이체 + 반복 거래의 결제 수단 복사
-- 1) private.process_card_payments: 카드마다 기준일 다음 날 ~ 오늘 사이의 결제일 중 자동 이체(card_auto)가 없는 날을 모두 처리한다.
--    금액 = 기준 잔액 + (기준일, 이용 기간 종료일] 카드 지출·카드에서 나간 이체 − (기준일, 결제일) 카드로 들어온 이체
--    (기준일이 종료일보다 늦으면 기준 잔액 전체가 그 결제일에 낼 돈이 된다). 0 이하면 만들지 않는다.
--    결제 계좌가 없거나 계좌가 아니면 건너뛴다. (to_asset_id, occurred_at) 부분 유니크 인덱스로 중복 실행에도 한 건만 생긴다.
--    규칙은 public.asset_balances의 next_billing_* 와 같다.
-- 2) process_recurring_transactions(20261202070824 정의 기준)가 복사본에 원본의 asset_id도 넣는다.

CREATE OR REPLACE FUNCTION private.process_card_payments(p_today DATE DEFAULT (now() AT TIME ZONE 'Asia/Seoul')::date)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c RECORD;
  m DATE;
  em DATE;
  b DATE;
  e DATE;
  amt NUMERIC;
  rows_added INTEGER;
  n INTEGER := 0;
BEGIN
  FOR c IN
    SELECT card.id, card.user_id, card.name, card.amount, card.updated_at,
           card.billing_day, card.cycle_end_day, card.cycle_end_month_offset,
           acc.id AS pay_account_id
    FROM public.assets card
    JOIN public.assets acc
      ON acc.id = card.pay_account_id
     AND acc.kind = 'account'
     AND acc.user_id = card.user_id
    WHERE card.kind = 'card'
      AND card.updated_at < p_today
  LOOP
    m := date_trunc('month', c.updated_at)::date;
    WHILE m <= p_today LOOP
      b := (m + (least(c.billing_day, extract(day FROM m + interval '1 month' - interval '1 day')::integer) - 1))::date;
      IF b > c.updated_at AND b <= p_today
         AND NOT EXISTS (
           SELECT 1 FROM public.transfers t
           WHERE t.to_asset_id = c.id AND t.source = 'card_auto' AND t.occurred_at = b
         )
      THEN
        em := (m - make_interval(months => c.cycle_end_month_offset))::date;
        e := CASE
               WHEN c.cycle_end_day = 0 THEN (em + interval '1 month' - interval '1 day')::date
               ELSE (em + (least(c.cycle_end_day, extract(day FROM em + interval '1 month' - interval '1 day')::integer) - 1))::date
             END;
        amt := c.amount
          + coalesce((SELECT sum(x.amount) FROM public.expenses x
                      WHERE x.asset_id = c.id AND x.user_id = c.user_id
                        AND x.occurred_at > c.updated_at AND x.occurred_at <= e), 0)
          + coalesce((SELECT sum(t.amount) FROM public.transfers t
                      WHERE t.from_asset_id = c.id AND t.user_id = c.user_id
                        AND t.occurred_at > c.updated_at AND t.occurred_at <= e), 0)
          - coalesce((SELECT sum(t.amount) FROM public.transfers t
                      WHERE t.to_asset_id = c.id AND t.user_id = c.user_id
                        AND t.occurred_at > c.updated_at AND t.occurred_at < b), 0);
        IF amt > 0 THEN
          INSERT INTO public.transfers (user_id, from_asset_id, to_asset_id, amount, occurred_at, memo, source)
          VALUES (c.user_id, c.pay_account_id, c.id, amt, b,
                  c.name || ' ' || extract(month FROM b)::integer || '월 카드 대금', 'card_auto')
          ON CONFLICT (to_asset_id, occurred_at) WHERE source = 'card_auto' DO NOTHING;
          GET DIAGNOSTICS rows_added = ROW_COUNT;
          n := n + rows_added;
        END IF;
      END IF;
      m := (m + interval '1 month')::date;
    END LOOP;
  END LOOP;

  RETURN n;
END;
$$;

CREATE OR REPLACE FUNCTION private.process_recurring_transactions(p_today DATE DEFAULT (now() AT TIME ZONE 'Asia/Seoul')::date)
RETURNS TABLE (expenses_created INTEGER, incomes_created INTEGER)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  r RECORD;
  k INTEGER;
  d DATE;
  pending_from DATE;
  n_exp INTEGER := 0;
  n_inc INTEGER := 0;
  max_steps CONSTANT INTEGER := 1000;
BEGIN
  FOR r IN
    SELECT * FROM public.expenses
    WHERE recurrence_frequency IN ('weekly', 'monthly')
      AND private.recurrence_date(occurred_at, recurrence_frequency, recurrence_interval, 1) <= p_today
    FOR UPDATE
  LOOP
    pending_from := coalesce(r.next_occurrence, private.recurrence_date(r.occurred_at, r.recurrence_frequency, r.recurrence_interval, 1));
    k := 1;
    LOOP
      d := private.recurrence_date(r.occurred_at, r.recurrence_frequency, r.recurrence_interval, k);
      EXIT WHEN d > p_today OR k > max_steps;
      -- d 다음 격자 날짜가 pending_from보다 뒤면 d는 아직 만들지 않은 날짜다
      IF private.recurrence_date(r.occurred_at, r.recurrence_frequency, r.recurrence_interval, k + 1) > pending_from THEN
        INSERT INTO public.expenses (user_id, category_id, budget_id, amount, occurred_at, memo, asset_id)
        VALUES (r.user_id, r.category_id, private.matching_budget_id(r.budget_id, d), r.amount, d, r.memo, r.asset_id);
        n_exp := n_exp + 1;
      END IF;
      k := k + 1;
    END LOOP;
    IF r.next_occurrence IS DISTINCT FROM d THEN
      UPDATE public.expenses SET next_occurrence = d WHERE id = r.id;
    END IF;
  END LOOP;

  FOR r IN
    SELECT * FROM public.incomes
    WHERE recurrence_frequency IN ('weekly', 'monthly')
      AND private.recurrence_date(occurred_at, recurrence_frequency, recurrence_interval, 1) <= p_today
    FOR UPDATE
  LOOP
    pending_from := coalesce(r.next_occurrence, private.recurrence_date(r.occurred_at, r.recurrence_frequency, r.recurrence_interval, 1));
    k := 1;
    LOOP
      d := private.recurrence_date(r.occurred_at, r.recurrence_frequency, r.recurrence_interval, k);
      EXIT WHEN d > p_today OR k > max_steps;
      IF private.recurrence_date(r.occurred_at, r.recurrence_frequency, r.recurrence_interval, k + 1) > pending_from THEN
        INSERT INTO public.incomes (user_id, category_id, amount, occurred_at, memo, asset_id)
        VALUES (r.user_id, r.category_id, r.amount, d, r.memo, r.asset_id);
        n_inc := n_inc + 1;
      END IF;
      k := k + 1;
    END LOOP;
    IF r.next_occurrence IS DISTINCT FROM d THEN
      UPDATE public.incomes SET next_occurrence = d WHERE id = r.id;
    END IF;
  END LOOP;

  RETURN QUERY SELECT n_exp, n_inc;
END;
$$;

REVOKE ALL ON FUNCTION private.process_card_payments(DATE) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.process_recurring_transactions(DATE) FROM PUBLIC, anon, authenticated;

-- 매일 00:06 KST (15:06 UTC), 반복 거래(00:05) 바로 뒤
SELECT cron.schedule(
  'process-card-payments',
  '6 15 * * *',
  $$SELECT private.process_card_payments()$$
);
