-- 계좌·카드 잔액 자동 계산: 데이터
-- 1) assets.kind로 직접 입력(manual) / 계좌(account) / 카드(card)를 나눈다. 기존 행은 모두 manual.
--    account·card의 amount·updated_at은 기준 잔액·기준일이다 (카드는 갚을 돈을 양수로).
-- 2) 지출·수입에 asset_id를 붙인다 (선택).
-- 3) 계좌 사이 이체(transfers)를 기록한다. 지출·수입 통계와 예산에는 들어가지 않는다.

ALTER TABLE public.assets
  ADD COLUMN kind TEXT NOT NULL DEFAULT 'manual' CHECK (kind IN ('manual', 'account', 'card')),
  ADD COLUMN pay_account_id UUID REFERENCES public.assets(id) ON DELETE SET NULL,
  ADD COLUMN billing_day SMALLINT CHECK (billing_day BETWEEN 1 AND 31),
  ADD COLUMN cycle_end_day SMALLINT CHECK (cycle_end_day BETWEEN 0 AND 31),
  ADD COLUMN cycle_end_month_offset SMALLINT CHECK (cycle_end_month_offset BETWEEN 0 AND 2);

ALTER TABLE public.assets
  -- 카드 전용 컬럼은 카드에만
  ADD CONSTRAINT assets_card_fields_only_for_card CHECK (
    kind = 'card'
    OR (pay_account_id IS NULL AND billing_day IS NULL AND cycle_end_day IS NULL AND cycle_end_month_offset IS NULL)
  ),
  -- 카드는 결제일·이용 기간이 있어야 한다 (결제 계좌는 나중에 정해도 된다)
  ADD CONSTRAINT assets_card_requires_cycle CHECK (
    kind <> 'card'
    OR (billing_day IS NOT NULL AND cycle_end_day IS NOT NULL AND cycle_end_month_offset IS NOT NULL)
  ),
  -- 같은 달에 끝나는 이용 기간은 결제일 전에 끝나야 한다 (0 = 말일은 같은 달이면 결제일보다 늦다)
  ADD CONSTRAINT assets_card_cycle_before_billing CHECK (
    cycle_end_month_offset IS DISTINCT FROM 0
    OR (cycle_end_day BETWEEN 1 AND billing_day - 1)
  ),
  ADD CONSTRAINT assets_pay_account_not_self CHECK (pay_account_id IS DISTINCT FROM id);

COMMENT ON COLUMN public.assets.kind IS 'manual: 직접 입력, account: 잔액 자동 계산, card: 갚을 돈 자동 계산. account·card의 amount/updated_at은 기준 잔액/기준일';
COMMENT ON COLUMN public.assets.pay_account_id IS '카드 전용. 결제 계좌(kind = account)';
COMMENT ON COLUMN public.assets.billing_day IS '카드 전용. 결제일(1–31, 그 달에 없으면 말일)';
COMMENT ON COLUMN public.assets.cycle_end_day IS '카드 전용. 이용 기간 종료일(0 = 말일)';
COMMENT ON COLUMN public.assets.cycle_end_month_offset IS '카드 전용. 결제월 기준 몇 달 전에 이용 기간이 끝나는지';

ALTER TABLE public.expenses
  ADD COLUMN asset_id UUID REFERENCES public.assets(id) ON DELETE SET NULL;
ALTER TABLE public.incomes
  ADD COLUMN asset_id UUID REFERENCES public.assets(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.expenses.asset_id IS '결제 수단(계좌 또는 카드)';
COMMENT ON COLUMN public.incomes.asset_id IS '입금 계좌';

CREATE TABLE public.transfers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  from_asset_id UUID NOT NULL REFERENCES public.assets(id) ON DELETE CASCADE,
  to_asset_id UUID NOT NULL REFERENCES public.assets(id) ON DELETE CASCADE,
  amount NUMERIC NOT NULL CHECK (amount > 0),
  occurred_at DATE NOT NULL,
  memo TEXT,
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'card_auto')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (from_asset_id <> to_asset_id)
);

COMMENT ON TABLE public.transfers IS '계좌·카드 사이 이체. 지출·수입 통계와 예산에 포함하지 않는다. card_auto는 카드 결제일 자동 이체';

ALTER TABLE public.transfers ENABLE ROW LEVEL SECURITY;

-- 양쪽 자산이 모두 본인 것이어야 한다
CREATE POLICY "transfers_select" ON public.transfers FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY "transfers_insert" ON public.transfers FOR INSERT TO authenticated WITH CHECK (
  (SELECT auth.uid()) = user_id
  AND EXISTS (SELECT 1 FROM public.assets a WHERE a.id = from_asset_id AND a.user_id = (SELECT auth.uid()))
  AND EXISTS (SELECT 1 FROM public.assets a WHERE a.id = to_asset_id AND a.user_id = (SELECT auth.uid()))
);
CREATE POLICY "transfers_update" ON public.transfers FOR UPDATE TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK (
  (SELECT auth.uid()) = user_id
  AND EXISTS (SELECT 1 FROM public.assets a WHERE a.id = from_asset_id AND a.user_id = (SELECT auth.uid()))
  AND EXISTS (SELECT 1 FROM public.assets a WHERE a.id = to_asset_id AND a.user_id = (SELECT auth.uid()))
);
CREATE POLICY "transfers_delete" ON public.transfers FOR DELETE TO authenticated USING ((SELECT auth.uid()) = user_id);

-- 외래키 인덱스
CREATE INDEX IF NOT EXISTS idx_assets_pay_account_id ON public.assets (pay_account_id);
CREATE INDEX IF NOT EXISTS idx_expenses_asset_id ON public.expenses (asset_id);
CREATE INDEX IF NOT EXISTS idx_incomes_asset_id ON public.incomes (asset_id);
CREATE INDEX IF NOT EXISTS idx_transfers_user_id ON public.transfers (user_id);
CREATE INDEX IF NOT EXISTS idx_transfers_from_asset_id ON public.transfers (from_asset_id);
CREATE INDEX IF NOT EXISTS idx_transfers_to_asset_id ON public.transfers (to_asset_id);

-- 카드 결제일 자동 이체는 카드·결제일마다 한 건 (크론이 두 번 돌아도 중복되지 않게)
CREATE UNIQUE INDEX IF NOT EXISTS uq_transfers_card_auto ON public.transfers (to_asset_id, occurred_at) WHERE source = 'card_auto';
