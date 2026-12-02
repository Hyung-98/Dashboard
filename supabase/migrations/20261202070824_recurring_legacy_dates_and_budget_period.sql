-- 반복 자동 생성 보완
-- 1) 이전 화면이 저장한 다음 발생일은 월말에서 넘침이 있었다 (1/31 → 3/3).
--    저장된 next_occurrence가 원본 기준 날짜 격자에 없으면, 그 날짜 이하의 마지막 격자 날짜부터 만든다 (3/3 → 2/28부터).
--    격자 위의 값이면 기존과 같다 (그 이전 날짜는 이미 만든 것으로 본다).
--    대상 판단도 저장값 대신 실제로 만들 날짜로 하므로, 넘친 값 때문에 생성이 늦어지지 않는다.
-- 2) 원본 지출이 예산에 연결돼 있으면, 생성되는 항목은 그 날짜가 속한 기간의 같은 카테고리·주기 예산에 연결한다.
--    해당 기간 예산이 없으면 연결하지 않는다 (예산 화면이 기간이 맞는 지출만 집계하므로).

CREATE OR REPLACE FUNCTION private.matching_budget_id(p_budget_id UUID, p_date DATE)
RETURNS UUID
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT b2.id
  FROM public.budgets b
  JOIN public.budgets b2
    ON b2.user_id IS NOT DISTINCT FROM b.user_id
   AND b2.category_id = b.category_id
   AND b2.period = b.period
  WHERE b.id = p_budget_id
    AND CASE b2.period
          WHEN 'monthly' THEN date_trunc('month', b2.period_start) = date_trunc('month', p_date)
          ELSE date_trunc('year', b2.period_start) = date_trunc('year', p_date)
        END
  ORDER BY (b2.id = b.id) DESC, b2.period_start DESC
  LIMIT 1;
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
        INSERT INTO public.expenses (user_id, category_id, budget_id, amount, occurred_at, memo)
        VALUES (r.user_id, r.category_id, private.matching_budget_id(r.budget_id, d), r.amount, d, r.memo);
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
        INSERT INTO public.incomes (user_id, category_id, amount, occurred_at, memo)
        VALUES (r.user_id, r.category_id, r.amount, d, r.memo);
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

REVOKE ALL ON FUNCTION private.matching_budget_id(UUID, DATE) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.process_recurring_transactions(DATE) FROM PUBLIC, anon, authenticated;
