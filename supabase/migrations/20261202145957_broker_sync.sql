-- 증권 계좌 연동(나무·토스): 보유 종목과 예수금을 증권사에서 가져온다
-- 1) stock_holdings.source로 직접 입력(manual)과 증권사(nh·toss)에서 가져온 행을 나눈다. 기존 행은 모두 manual.
-- 2) 예수금은 assets(kind = manual)에 broker_source·broker_account를 붙여 계좌마다 한 행으로 둔다.
-- 3) 동기화 기록(broker_sync_runs)은 본인만 읽는다. 쓰기는 Edge Function(서비스 역할)만 한다.
-- 4) 증권사 접근 토큰은 private 스키마에 캐시한다 (나무는 재발급할 때마다 보안 알림이 가므로 만료 전까지 재사용).
-- 5) 아래 RPC는 서비스 역할 전용이다. PUBLIC·anon·authenticated의 EXECUTE를 회수한다.
-- broker_account에는 계좌번호 원문이 아니라 뒤 4자리만 저장한다.

ALTER TABLE public.stock_holdings
  ADD COLUMN source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'nh', 'toss')),
  ADD COLUMN broker_account TEXT,
  ADD COLUMN synced_at TIMESTAMPTZ;
ALTER TABLE public.stock_holdings
  ADD CONSTRAINT stock_holdings_broker_account_only_for_broker CHECK ((source = 'manual') = (broker_account IS NULL));
CREATE UNIQUE INDEX IF NOT EXISTS uq_stock_holdings_broker
  ON public.stock_holdings (user_id, source, broker_account, market, symbol) WHERE source <> 'manual';

COMMENT ON COLUMN public.stock_holdings.source IS 'manual: 직접 입력, nh·toss: 증권사에서 가져옴 (동기화 때 덮어씀)';
COMMENT ON COLUMN public.stock_holdings.broker_account IS '증권사 계좌번호 뒤 4자리 (원문 저장 안 함)';

ALTER TABLE public.assets
  ADD COLUMN broker_source TEXT CHECK (broker_source IN ('nh', 'toss')),
  ADD COLUMN broker_account TEXT;
ALTER TABLE public.assets
  ADD CONSTRAINT assets_broker_cash_fields CHECK (
    (broker_source IS NULL) = (broker_account IS NULL)
    AND (broker_source IS NULL OR kind = 'manual')
  );
CREATE UNIQUE INDEX IF NOT EXISTS uq_assets_broker_cash
  ON public.assets (user_id, broker_source, broker_account) WHERE broker_source IS NOT NULL;

COMMENT ON COLUMN public.assets.broker_source IS '증권사 예수금 자산이면 nh·toss (동기화 때 amount를 덮어씀)';

CREATE TABLE public.broker_sync_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  broker TEXT NOT NULL CHECK (broker IN ('nh', 'toss')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'ok', 'error')),
  error_code TEXT,
  holdings_count INTEGER
);

ALTER TABLE public.broker_sync_runs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "broker_sync_runs_select" ON public.broker_sync_runs FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
REVOKE INSERT, UPDATE, DELETE ON public.broker_sync_runs FROM anon, authenticated;
CREATE INDEX IF NOT EXISTS idx_broker_sync_runs_user_id ON public.broker_sync_runs (user_id, broker, started_at DESC);

CREATE TABLE private.broker_token_cache (
  broker TEXT PRIMARY KEY CHECK (broker IN ('nh', 'toss')),
  key_hash TEXT NOT NULL,
  access_token TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);
REVOKE ALL ON private.broker_token_cache FROM PUBLIC, anon, authenticated;

-- 만료 5분 전까지만 캐시를 돌려준다. key_hash가 다르면(키를 바꿨으면) 새로 발급한다.
CREATE OR REPLACE FUNCTION public.broker_token_get(p_broker TEXT, p_key_hash TEXT)
RETURNS TEXT
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT c.access_token FROM private.broker_token_cache c
  WHERE c.broker = p_broker AND c.key_hash = p_key_hash AND c.expires_at > now() + interval '5 minutes';
$$;

CREATE OR REPLACE FUNCTION public.broker_token_put(p_broker TEXT, p_key_hash TEXT, p_token TEXT, p_expires_at TIMESTAMPTZ)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  INSERT INTO private.broker_token_cache (broker, key_hash, access_token, expires_at)
  VALUES (p_broker, p_key_hash, p_token, p_expires_at)
  ON CONFLICT (broker) DO UPDATE
    SET key_hash = EXCLUDED.key_hash, access_token = EXCLUDED.access_token, expires_at = EXCLUDED.expires_at;
$$;

CREATE OR REPLACE FUNCTION public.broker_token_clear(p_broker TEXT)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  DELETE FROM private.broker_token_cache WHERE broker = p_broker;
$$;

-- 동기화 시작. 같은 증권사를 60초 안에 다시 시작하면 'cooldown' 오류를 낸다.
CREATE OR REPLACE FUNCTION public.broker_sync_begin(p_user UUID, p_broker TEXT)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_id UUID;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('broker_sync:' || p_user::text || ':' || p_broker));
  IF EXISTS (
    SELECT 1 FROM public.broker_sync_runs r
    WHERE r.user_id = p_user AND r.broker = p_broker AND r.started_at > now() - interval '60 seconds'
  ) THEN
    RAISE EXCEPTION 'cooldown' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.broker_sync_runs (user_id, broker) VALUES (p_user, p_broker) RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.broker_sync_finish(p_run UUID, p_status TEXT, p_error_code TEXT, p_holdings_count INTEGER)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  UPDATE public.broker_sync_runs
  SET finished_at = now(), status = p_status, error_code = p_error_code, holdings_count = p_holdings_count
  WHERE id = p_run;
$$;

-- 증권사 응답 전체를 한 트랜잭션으로 반영한다. Edge Function은 응답이 완전할 때만 부른다.
-- p_accounts: [{ "account": "1234", "cash": 1000, "holdings": [{ "market", "symbol", "name", "quantity", "average_buy_price" }] }]
-- 직접 입력(source = manual) 행은 건드리지 않는다. 응답에 없는 종목·계좌의 보유 종목은 지운다.
-- 예수금 자산은 지우지 않고(이체 기록이 연결돼 있을 수 있다) 응답에 없는 계좌면 0원으로 둔다.
-- 미국 종목의 거래소는 증권사가 주지 않으므로, 같은 종목에 이미 지정된 값이 있으면 유지한다.
CREATE OR REPLACE FUNCTION public.broker_apply_sync(p_user UUID, p_broker TEXT, p_accounts JSONB)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  a JSONB;
  h JSONB;
  n INTEGER := 0;
  v_now TIMESTAMPTZ := now();
  v_today DATE := (now() AT TIME ZONE 'Asia/Seoul')::date;
  v_label TEXT := CASE p_broker WHEN 'nh' THEN '나무' WHEN 'toss' THEN '토스' END;
BEGIN
  IF v_label IS NULL THEN RAISE EXCEPTION 'invalid broker'; END IF;
  IF jsonb_typeof(p_accounts) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'invalid payload'; END IF;

  DELETE FROM public.stock_holdings s
  WHERE s.user_id = p_user AND s.source = p_broker
    AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p_accounts) x WHERE x->>'account' = s.broker_account);

  FOR a IN SELECT value FROM jsonb_array_elements(p_accounts) LOOP
    DELETE FROM public.stock_holdings s
    WHERE s.user_id = p_user AND s.source = p_broker AND s.broker_account = a->>'account'
      AND NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements(a->'holdings') y
        WHERE y->>'market' = s.market AND y->>'symbol' = s.symbol
      );

    FOR h IN SELECT value FROM jsonb_array_elements(a->'holdings') LOOP
      INSERT INTO public.stock_holdings
        (user_id, symbol, market, name, quantity, average_buy_price, source, broker_account, synced_at, updated_at, exchange)
      VALUES (
        p_user, h->>'symbol', h->>'market', h->>'name',
        (h->>'quantity')::numeric, (h->>'average_buy_price')::numeric,
        p_broker, a->>'account', v_now, v_now,
        (SELECT m.exchange FROM public.stock_holdings m
         WHERE m.user_id = p_user AND m.market = 'US' AND m.symbol = h->>'symbol' AND m.exchange IS NOT NULL
         LIMIT 1)
      )
      ON CONFLICT (user_id, source, broker_account, market, symbol) WHERE source <> 'manual'
      DO UPDATE SET
        name = EXCLUDED.name,
        quantity = EXCLUDED.quantity,
        average_buy_price = EXCLUDED.average_buy_price,
        synced_at = EXCLUDED.synced_at,
        updated_at = EXCLUDED.updated_at,
        exchange = coalesce(public.stock_holdings.exchange, EXCLUDED.exchange);
      n := n + 1;
    END LOOP;

    INSERT INTO public.assets (user_id, name, amount, updated_at, kind, broker_source, broker_account)
    VALUES (p_user, v_label || ' 예수금 (' || (a->>'account') || ')', greatest((a->>'cash')::numeric, 0), v_today, 'manual', p_broker, a->>'account')
    ON CONFLICT (user_id, broker_source, broker_account) WHERE broker_source IS NOT NULL
    DO UPDATE SET amount = EXCLUDED.amount, updated_at = EXCLUDED.updated_at;
  END LOOP;

  UPDATE public.assets c
  SET amount = 0, updated_at = v_today
  WHERE c.user_id = p_user AND c.broker_source = p_broker
    AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p_accounts) x WHERE x->>'account' = c.broker_account);

  RETURN n;
END;
$$;

REVOKE ALL ON FUNCTION public.broker_token_get(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.broker_token_put(TEXT, TEXT, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.broker_token_clear(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.broker_sync_begin(UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.broker_sync_finish(UUID, TEXT, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.broker_apply_sync(UUID, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.broker_token_get(TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.broker_token_put(TEXT, TEXT, TEXT, TIMESTAMPTZ) TO service_role;
GRANT EXECUTE ON FUNCTION public.broker_token_clear(TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.broker_sync_begin(UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.broker_sync_finish(UUID, TEXT, TEXT, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.broker_apply_sync(UUID, TEXT, JSONB) TO service_role;
