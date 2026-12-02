-- 반복 지출·수입 자동 생성
-- 반복 설정(recurrence_frequency = weekly | monthly)이 있는 행을 "원본"으로 보고,
-- 다음 발생일(next_occurrence)이 오늘(KST) 이하이면 그 날짜로 일회성 항목을 복사해 만든 뒤 next_occurrence를 다음 날짜로 옮긴다.
-- 작업이 며칠 밀렸으면 빠진 날짜를 모두 채운다.
-- 날짜는 원본 발생일 + k × 간격으로 계산한다. 월말(31일 등)이 다음 달에 없으면 말일로 맞추되,
-- 기준이 원본 날짜라서 1/31 → 2/28 → 3/31처럼 원래 날짜로 돌아온다 (프론트 nextOccurrence와 같은 규칙).

CREATE OR REPLACE FUNCTION private.recurrence_date(p_anchor DATE, p_freq TEXT, p_interval INTEGER, p_k INTEGER)
RETURNS DATE
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE p_freq
    WHEN 'weekly'  THEN p_anchor + (7 * p_interval * p_k)
    WHEN 'monthly' THEN (p_anchor + make_interval(months => p_interval * p_k))::date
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
      AND coalesce(next_occurrence, private.recurrence_date(occurred_at, recurrence_frequency, recurrence_interval, 1)) <= p_today
    FOR UPDATE
  LOOP
    pending_from := coalesce(r.next_occurrence, private.recurrence_date(r.occurred_at, r.recurrence_frequency, r.recurrence_interval, 1));
    k := 1;
    LOOP
      d := private.recurrence_date(r.occurred_at, r.recurrence_frequency, r.recurrence_interval, k);
      EXIT WHEN d > p_today OR k > max_steps;
      IF d >= pending_from THEN
        INSERT INTO public.expenses (user_id, category_id, budget_id, amount, occurred_at, memo)
        VALUES (r.user_id, r.category_id, r.budget_id, r.amount, d, r.memo);
        n_exp := n_exp + 1;
      END IF;
      k := k + 1;
    END LOOP;
    UPDATE public.expenses SET next_occurrence = d WHERE id = r.id;
  END LOOP;

  FOR r IN
    SELECT * FROM public.incomes
    WHERE recurrence_frequency IN ('weekly', 'monthly')
      AND coalesce(next_occurrence, private.recurrence_date(occurred_at, recurrence_frequency, recurrence_interval, 1)) <= p_today
    FOR UPDATE
  LOOP
    pending_from := coalesce(r.next_occurrence, private.recurrence_date(r.occurred_at, r.recurrence_frequency, r.recurrence_interval, 1));
    k := 1;
    LOOP
      d := private.recurrence_date(r.occurred_at, r.recurrence_frequency, r.recurrence_interval, k);
      EXIT WHEN d > p_today OR k > max_steps;
      IF d >= pending_from THEN
        INSERT INTO public.incomes (user_id, category_id, amount, occurred_at, memo)
        VALUES (r.user_id, r.category_id, r.amount, d, r.memo);
        n_inc := n_inc + 1;
      END IF;
      k := k + 1;
    END LOOP;
    UPDATE public.incomes SET next_occurrence = d WHERE id = r.id;
  END LOOP;

  RETURN QUERY SELECT n_exp, n_inc;
END;
$$;

REVOKE ALL ON FUNCTION private.recurrence_date(DATE, TEXT, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.process_recurring_transactions(DATE) FROM PUBLIC, anon, authenticated;

-- 매일 00:05 KST (15:05 UTC)
SELECT cron.schedule(
  'process-recurring-transactions',
  '5 15 * * *',
  $$SELECT private.process_recurring_transactions()$$
);