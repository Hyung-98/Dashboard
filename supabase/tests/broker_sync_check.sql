-- 증권 계좌 연동 DB 검증 (운영 DB에서도 안전하게 실행 가능)
-- 테스트 행을 넣고 확인한 뒤, 마지막에 RAISE EXCEPTION으로 전부 롤백한다.
-- 통과하면 'BROKER_SYNC_CHECK_PASSED' 오류로 끝난다. 다른 메시지면 실패다.
DO $check$
DECLARE
  uid UUID := gen_random_uuid();
  run UUID;
  n INTEGER;
  v_amount NUMERIC;
  v_exchange TEXT;
  rejected BOOLEAN;
BEGIN
  INSERT INTO auth.users (id, aud, role, email) VALUES (uid, 'authenticated', 'authenticated', uid || '@broker-check.invalid');

  -- 직접 입력한 종목 (같은 종목이 증권사에서 들어와도 그대로 남아야 한다)
  INSERT INTO public.stock_holdings (user_id, symbol, market, name, quantity, average_buy_price)
  VALUES (uid, '005930', 'KR', '삼성전자(직접)', 3, 60000);
  INSERT INTO public.stock_holdings (user_id, symbol, market, name, quantity, average_buy_price, exchange)
  VALUES (uid, 'KO', 'US', '코카콜라(직접)', 1, 60, 'NYS');

  -- 1차 동기화: 계좌 2개
  n := public.broker_apply_sync(uid, 'nh', '[
    {"account": "1111", "cash": 500000, "holdings": [
      {"market": "KR", "symbol": "005930", "name": "삼성전자", "quantity": 10, "average_buy_price": 70000},
      {"market": "US", "symbol": "KO", "name": "코카콜라", "quantity": 2.5, "average_buy_price": 61.2},
      {"market": "US", "symbol": "AAPL", "name": "애플", "quantity": 1, "average_buy_price": 190}
    ]},
    {"account": "2222", "cash": 1000, "holdings": []}
  ]'::jsonb);
  IF n <> 3 THEN RAISE EXCEPTION 'first sync count: %', n; END IF;
  IF (SELECT count(*) FROM public.stock_holdings WHERE user_id = uid AND source = 'manual') <> 2 THEN RAISE EXCEPTION 'manual rows changed'; END IF;
  IF (SELECT quantity FROM public.stock_holdings WHERE user_id = uid AND source = 'manual' AND symbol = '005930') <> 3 THEN RAISE EXCEPTION 'manual quantity changed'; END IF;
  SELECT exchange INTO v_exchange FROM public.stock_holdings WHERE user_id = uid AND source = 'nh' AND symbol = 'KO';
  IF v_exchange IS DISTINCT FROM 'NYS' THEN RAISE EXCEPTION 'exchange not carried over: %', v_exchange; END IF;
  SELECT amount INTO v_amount FROM public.assets WHERE user_id = uid AND broker_source = 'nh' AND broker_account = '1111';
  IF v_amount <> 500000 THEN RAISE EXCEPTION 'cash: %', v_amount; END IF;
  IF (SELECT kind FROM public.assets WHERE user_id = uid AND broker_source = 'nh' AND broker_account = '1111') <> 'manual' THEN RAISE EXCEPTION 'cash kind'; END IF;

  -- 2차 동기화: AAPL 매도, 삼성전자 수량 변경, 2222 계좌 해지. 같은 내용을 두 번 넣어도 결과가 같아야 한다
  FOR i IN 1..2 LOOP
    n := public.broker_apply_sync(uid, 'nh', '[
      {"account": "1111", "cash": 420000, "holdings": [
        {"market": "KR", "symbol": "005930", "name": "삼성전자", "quantity": 12, "average_buy_price": 71000},
        {"market": "US", "symbol": "KO", "name": "코카콜라", "quantity": 2.5, "average_buy_price": 61.2}
      ]}
    ]'::jsonb);
  END LOOP;
  IF (SELECT count(*) FROM public.stock_holdings WHERE user_id = uid AND source = 'nh') <> 2 THEN RAISE EXCEPTION 'second sync rows'; END IF;
  IF EXISTS (SELECT 1 FROM public.stock_holdings WHERE user_id = uid AND source = 'nh' AND symbol = 'AAPL') THEN RAISE EXCEPTION 'sold holding kept'; END IF;
  IF (SELECT quantity FROM public.stock_holdings WHERE user_id = uid AND source = 'nh' AND symbol = '005930') <> 12 THEN RAISE EXCEPTION 'quantity not updated'; END IF;
  IF (SELECT amount FROM public.assets WHERE user_id = uid AND broker_source = 'nh' AND broker_account = '2222') <> 0 THEN RAISE EXCEPTION 'closed account cash not zeroed'; END IF;
  IF (SELECT count(*) FROM public.assets WHERE user_id = uid AND broker_source = 'nh') <> 2 THEN RAISE EXCEPTION 'cash asset deleted or duplicated'; END IF;
  IF (SELECT count(*) FROM public.stock_holdings WHERE user_id = uid AND source = 'manual') <> 2 THEN RAISE EXCEPTION 'manual rows changed (2)'; END IF;

  -- 잘못된 증권사·형식은 거부
  rejected := false;
  BEGIN PERFORM public.broker_apply_sync(uid, 'kb', '[]'::jsonb); EXCEPTION WHEN OTHERS THEN rejected := true; END;
  IF NOT rejected THEN RAISE EXCEPTION 'invalid broker accepted'; END IF;
  rejected := false;
  BEGIN PERFORM public.broker_apply_sync(uid, 'nh', '{}'::jsonb); EXCEPTION WHEN OTHERS THEN rejected := true; END;
  IF NOT rejected THEN RAISE EXCEPTION 'invalid payload accepted'; END IF;

  -- 60초 쿨다운
  run := public.broker_sync_begin(uid, 'nh');
  PERFORM public.broker_sync_finish(run, 'ok', NULL, 2);
  rejected := false;
  BEGIN PERFORM public.broker_sync_begin(uid, 'nh'); EXCEPTION WHEN OTHERS THEN rejected := SQLERRM = 'cooldown'; END;
  IF NOT rejected THEN RAISE EXCEPTION 'cooldown not enforced'; END IF;
  -- 다른 증권사는 따로 센다
  PERFORM public.broker_sync_begin(uid, 'toss');

  -- 토큰 캐시: 키가 바뀌거나 만료가 가까우면 돌려주지 않는다
  PERFORM public.broker_token_put('nh', 'hash-a', 'tok', now() + interval '1 hour');
  IF public.broker_token_get('nh', 'hash-a') IS DISTINCT FROM 'tok' THEN RAISE EXCEPTION 'token get'; END IF;
  IF public.broker_token_get('nh', 'hash-b') IS NOT NULL THEN RAISE EXCEPTION 'token for other key'; END IF;
  PERFORM public.broker_token_put('nh', 'hash-a', 'tok2', now() + interval '2 minutes');
  IF public.broker_token_get('nh', 'hash-a') IS NOT NULL THEN RAISE EXCEPTION 'nearly expired token returned'; END IF;

  -- 권한: 브라우저 역할은 RPC를 부를 수 없고, 토큰 캐시를 읽을 수 없다
  IF has_function_privilege('authenticated', 'public.broker_apply_sync(uuid, text, jsonb)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.broker_apply_sync(uuid, text, jsonb)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.broker_token_get(text, text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.broker_token_get(text, text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.broker_sync_begin(uuid, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'rpc executable by browser roles';
  END IF;
  IF has_table_privilege('authenticated', 'private.broker_token_cache', 'SELECT')
     OR has_table_privilege('anon', 'private.broker_token_cache', 'SELECT') THEN
    RAISE EXCEPTION 'token cache readable by browser roles';
  END IF;
  IF NOT has_function_privilege('service_role', 'public.broker_apply_sync(uuid, text, jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'service_role cannot execute';
  END IF;
  IF has_table_privilege('authenticated', 'public.broker_sync_runs', 'INSERT') THEN
    RAISE EXCEPTION 'sync runs writable by authenticated';
  END IF;

  RAISE EXCEPTION 'BROKER_SYNC_CHECK_PASSED';
END;
$check$;
