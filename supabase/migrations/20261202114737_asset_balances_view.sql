-- 계좌·카드 잔액 뷰
-- 기준일(updated_at) 다음 날부터의 기록만 센다. 기준일 당일 기록은 기준 잔액(amount)에 들어 있다고 본다.
-- 자산 주인과 같은 user_id의 기록만 센다.
--   계좌 잔액   = 기준 잔액 + 수입 − 지출 + 들어온 이체 − 나간 이체
--   카드 갚을 돈 = 기준 잔액 + 지출 + 카드에서 나간 이체 − 카드로 들어온 이체(대금 결제)
--   직접 입력   = amount
-- 카드는 다음 결제일과 그날 낼 금액도 돌려준다 (private.process_card_payments와 같은 규칙):
--   결제일 = 그 달의 billing_day (없으면 말일). 오늘이 결제일이고 자동 이체가 이미 있으면 다음 달.
--   이용 기간 종료일 = 결제월 − cycle_end_month_offset 달의 cycle_end_day (0 또는 그 달에 없으면 말일)
--   금액 = 기준 잔액 + (기준일, 종료일] 지출·나간 이체 − (기준일, 결제일) 들어온 이체, 0 미만이면 0

CREATE VIEW public.asset_balances
WITH (security_invoker = true)
AS
SELECT
  a.id AS asset_id,
  a.kind,
  CASE a.kind
    WHEN 'account' THEN a.amount + m.inc - m.exp + m.tin - m.tout
    WHEN 'card' THEN a.amount + m.exp - m.tin + m.tout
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
    WHERE a.kind = 'account' AND i.asset_id = a.id AND i.user_id = a.user_id AND i.occurred_at > a.updated_at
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

COMMENT ON VIEW public.asset_balances IS '자산별 계산된 잔액(카드는 갚을 돈, 양수). 카드는 다음 결제일·결제 예정 금액 포함';

GRANT SELECT ON public.asset_balances TO authenticated;
REVOKE ALL ON public.asset_balances FROM anon;
