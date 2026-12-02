-- 저축 계좌와 저축 목표 연결
-- 1) assets.kind에 'savings'(예금·적금·파킹통장 등)를 추가한다. 잔액은 입출금 계좌(account)와 같이 계산한다.
-- 2) 저축 계좌는 지출의 결제 수단이 될 수 없다. 트리거로 막는다 (카드 결제 계좌는 원래 account만 된다).
--    반복 지출 원본이 나중에 저축 계좌가 된 계좌를 가리키면, 복사본은 결제 수단 없이 만든다 (크론 전체가 멈추지 않게).
-- 3) assets.savings_goal_id: 저축 계좌를 저축 목표에 연결한다. 한 계좌는 목표 하나, 목표 하나에 계좌 여러 개.
-- 4) 저축 계좌에서 빼는 이체는 허용한다 (화면에서 "저축에서 꺼냄"으로 표시).

ALTER TABLE public.assets DROP CONSTRAINT assets_kind_check;
ALTER TABLE public.assets
  ADD CONSTRAINT assets_kind_check CHECK (kind IN ('manual', 'account', 'savings', 'card'));

ALTER TABLE public.assets
  ADD COLUMN savings_goal_id UUID REFERENCES public.savings_goals(id) ON DELETE SET NULL;
ALTER TABLE public.assets
  ADD CONSTRAINT assets_savings_goal_only_for_savings CHECK (savings_goal_id IS NULL OR kind = 'savings');

CREATE INDEX IF NOT EXISTS idx_assets_savings_goal_id ON public.assets (savings_goal_id);

COMMENT ON COLUMN public.assets.kind IS 'manual: 직접 입력, account: 입출금 계좌, savings: 저축 계좌, card: 신용카드. account·savings·card의 amount/updated_at은 기준 잔액/기준일';
COMMENT ON COLUMN public.assets.savings_goal_id IS '저축 계좌 전용. 연결한 저축 목표 (목표의 모은 금액 = 연결된 계좌 잔액 합)';

-- 저축 계좌가 아니면 그대로, 저축 계좌면 NULL (반복 지출 복사용)
CREATE OR REPLACE FUNCTION private.expense_asset_id(p_asset_id UUID)
RETURNS UUID
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_asset_id IS NULL THEN NULL
    WHEN EXISTS (SELECT 1 FROM public.assets a WHERE a.id = p_asset_id AND a.kind = 'savings') THEN NULL
    ELSE p_asset_id
  END;
$$;

-- 지출을 저축 계좌에 새로 연결하면 거부한다. 이미 연결된 과거 지출(입출금 → 저축으로 바꾼 계좌)은 그대로 둔다.
CREATE OR REPLACE FUNCTION private.reject_savings_expense()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.asset_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.asset_id IS DISTINCT FROM OLD.asset_id)
     AND EXISTS (SELECT 1 FROM public.assets a WHERE a.id = NEW.asset_id AND a.kind = 'savings')
  THEN
    RAISE EXCEPTION '저축 계좌는 지출의 결제 수단으로 쓸 수 없어요.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER expenses_reject_savings_asset
  BEFORE INSERT OR UPDATE OF asset_id ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION private.reject_savings_expense();

-- 잔액 뷰: savings를 account와 같이 계산 (수입 연결 포함)
CREATE OR REPLACE VIEW public.asset_balances
WITH (security_invoker = true)
AS
SELECT
  a.id AS asset_id,
  a.kind,
  CASE
    WHEN a.kind IN ('account', 'savings') THEN a.amount + m.inc - m.exp + m.tin - m.tout
    WHEN a.kind = 'card' THEN a.amount + m.exp - m.tin + m.tout
    ELSE a.amount
  END AS balance,
  m.n::integer AS pending_count,
  nb.billing_date AS next_billing_date,
  CASE WHEN nb.billing_date IS NOT NULL THEN
    greatest(
      0,
      a.amount
      + coalesce(sum_until.spent, 0)
      - coalesce(sum_until.paid, 0)
    )
  END AS next_billing_amount
FROM public.assets a
CROSS JOIN LATERAL (
  SELECT
    coalesce(sum(x.amount) FILTER (WHERE x.t = 'inc'), 0) AS inc,
    coalesce(sum(x.amount) FILTER (WHERE x.t = 'exp'), 0) AS exp,
    coalesce(sum(x.amount) FILTER (WHERE x.t = 'tin'), 0) AS tin,
    coalesce(sum(x.amount) FILTER (WHERE x.t = 'tout'), 0) AS tout,
    count(x.t) AS n
  FROM (
    SELECT 'inc' AS t, i.amount FROM public.incomes i
    WHERE a.kind IN ('account', 'savings') AND i.asset_id = a.id AND i.user_id = a.user_id AND i.occurred_at > a.updated_at
    UNION ALL
    SELECT 'exp', e.amount FROM public.expenses e
    WHERE a.kind <> 'manual' AND e.asset_id = a.id AND e.user_id = a.user_id AND e.occurred_at > a.updated_at
    UNION ALL
    SELECT 'tin', t.amount FROM public.transfers t
    WHERE a.kind <> 'manual' AND t.to_asset_id = a.id AND t.user_id = a.user_id AND t.occurred_at > a.updated_at
    UNION ALL
    SELECT 'tout', t.amount FROM public.transfers t
    WHERE a.kind <> 'manual' AND t.from_asset_id = a.id AND t.user_id = a.user_id AND t.occurred_at > a.updated_at
  ) x
) m
LEFT JOIN LATERAL (
  SELECT c.billing_date, c.cycle_end
  FROM (
    SELECT
      (g.m + (least(a.billing_day, extract(day FROM g.m + interval '1 month' - interval '1 day')::integer) - 1))::date AS billing_date,
      CASE
        WHEN a.cycle_end_day = 0 THEN (em.m + interval '1 month' - interval '1 day')::date
        ELSE (em.m + (least(a.cycle_end_day, extract(day FROM em.m + interval '1 month' - interval '1 day')::integer) - 1))::date
      END AS cycle_end
    FROM (
      SELECT date_trunc('month', (now() AT TIME ZONE 'Asia/Seoul')::date)::date AS m
      UNION ALL
      SELECT (date_trunc('month', (now() AT TIME ZONE 'Asia/Seoul')::date) + interval '1 month')::date
    ) g
    CROSS JOIN LATERAL (
      SELECT (g.m - make_interval(months => a.cycle_end_month_offset))::date AS m
    ) em
  ) c
  WHERE a.kind = 'card'
    AND (
      c.billing_date > (now() AT TIME ZONE 'Asia/Seoul')::date
      OR (
        c.billing_date = (now() AT TIME ZONE 'Asia/Seoul')::date
        AND NOT EXISTS (
          SELECT 1 FROM public.transfers t
          WHERE t.to_asset_id = a.id AND t.source = 'card_auto' AND t.occurred_at = c.billing_date
        )
      )
    )
  ORDER BY c.billing_date
  LIMIT 1
) nb ON true
LEFT JOIN LATERAL (
  SELECT
    coalesce((SELECT sum(e.amount) FROM public.expenses e
     WHERE e.asset_id = a.id AND e.user_id = a.user_id AND e.occurred_at > a.updated_at AND e.occurred_at <= nb.cycle_end), 0)
    + coalesce((SELECT sum(t.amount) FROM public.transfers t
     WHERE t.from_asset_id = a.id AND t.user_id = a.user_id AND t.occurred_at > a.updated_at AND t.occurred_at <= nb.cycle_end), 0)
    AS spent,
    (SELECT sum(t.amount) FROM public.transfers t
     WHERE t.to_asset_id = a.id AND t.user_id = a.user_id AND t.occurred_at > a.updated_at AND t.occurred_at < nb.billing_date)
    AS paid
  WHERE nb.billing_date IS NOT NULL
) sum_until ON true;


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
        VALUES (r.user_id, r.category_id, private.matching_budget_id(r.budget_id, d), r.amount, d, r.memo, private.expense_asset_id(r.asset_id));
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


REVOKE ALL ON FUNCTION private.expense_asset_id(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.reject_savings_expense() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.process_recurring_transactions(DATE) FROM PUBLIC, anon, authenticated;
