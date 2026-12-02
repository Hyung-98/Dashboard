-- 증권 예수금에 이체 반영
-- 은행 계좌에서 증권 계좌 예수금으로 보낸 이체를 기록하면, 은행 잔액만 줄고 예수금은 그대로라 순자산이 잠깐 줄어 보였다.
-- 예수금 자산(broker_source가 있는 manual 자산)도 기준일(마지막 동기화) 이후 이체를 더하고 뺀다.
-- 다음 동기화 때 증권사 금액과 오늘 날짜로 기준이 다시 잡히므로 이중으로 세지 않는다.

CREATE OR REPLACE VIEW public.asset_balances
WITH (security_invoker = true)
AS
SELECT
  a.id AS asset_id,
  a.kind,
  CASE
    WHEN a.kind IN ('account', 'savings') THEN a.amount + m.inc - m.exp + m.tin - m.tout
    WHEN a.kind = 'card' THEN a.amount + m.exp - m.tin + m.tout
    WHEN a.broker_source IS NOT NULL THEN a.amount + m.tin - m.tout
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
    WHERE (a.kind <> 'manual' OR a.broker_source IS NOT NULL) AND t.to_asset_id = a.id AND t.user_id = a.user_id AND t.occurred_at > a.updated_at
    UNION ALL
    SELECT 'tout', t.amount FROM public.transfers t
    WHERE (a.kind <> 'manual' OR a.broker_source IS NOT NULL) AND t.from_asset_id = a.id AND t.user_id = a.user_id AND t.occurred_at > a.updated_at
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
