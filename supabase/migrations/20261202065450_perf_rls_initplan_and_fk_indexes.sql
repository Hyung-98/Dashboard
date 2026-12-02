-- 성능 정리 (동작 변화 없음)
-- 1) RLS 정책의 auth.uid()를 (SELECT auth.uid())로 감싸 행마다 다시 계산하지 않게 한다.
--    대상 역할을 authenticated로 명시한다 (anon 역할은 auth.uid()가 없어 원래도 접근 불가).
--    UPDATE에는 WITH CHECK를 명시해 다른 사용자로 user_id를 바꾸지 못하게 한다 (기존에도 USING이 적용되던 동작과 같음).
-- 2) 외래키 컬럼에 인덱스를 추가한다.

-- assets
DROP POLICY IF EXISTS "assets_select" ON public.assets;
DROP POLICY IF EXISTS "assets_insert" ON public.assets;
DROP POLICY IF EXISTS "assets_update" ON public.assets;
DROP POLICY IF EXISTS "assets_delete" ON public.assets;
CREATE POLICY "assets_select" ON public.assets FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY "assets_insert" ON public.assets FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "assets_update" ON public.assets FOR UPDATE TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "assets_delete" ON public.assets FOR DELETE TO authenticated USING ((SELECT auth.uid()) = user_id);

-- budgets
DROP POLICY IF EXISTS "budgets_select" ON public.budgets;
DROP POLICY IF EXISTS "budgets_insert" ON public.budgets;
DROP POLICY IF EXISTS "budgets_update" ON public.budgets;
DROP POLICY IF EXISTS "budgets_delete" ON public.budgets;
CREATE POLICY "budgets_select" ON public.budgets FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY "budgets_insert" ON public.budgets FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "budgets_update" ON public.budgets FOR UPDATE TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "budgets_delete" ON public.budgets FOR DELETE TO authenticated USING ((SELECT auth.uid()) = user_id);

-- expenses
DROP POLICY IF EXISTS "expenses_select" ON public.expenses;
DROP POLICY IF EXISTS "expenses_insert" ON public.expenses;
DROP POLICY IF EXISTS "expenses_update" ON public.expenses;
DROP POLICY IF EXISTS "expenses_delete" ON public.expenses;
CREATE POLICY "expenses_select" ON public.expenses FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY "expenses_insert" ON public.expenses FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "expenses_update" ON public.expenses FOR UPDATE TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "expenses_delete" ON public.expenses FOR DELETE TO authenticated USING ((SELECT auth.uid()) = user_id);

-- incomes
DROP POLICY IF EXISTS "incomes_select" ON public.incomes;
DROP POLICY IF EXISTS "incomes_insert" ON public.incomes;
DROP POLICY IF EXISTS "incomes_update" ON public.incomes;
DROP POLICY IF EXISTS "incomes_delete" ON public.incomes;
CREATE POLICY "incomes_select" ON public.incomes FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY "incomes_insert" ON public.incomes FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "incomes_update" ON public.incomes FOR UPDATE TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "incomes_delete" ON public.incomes FOR DELETE TO authenticated USING ((SELECT auth.uid()) = user_id);

-- savings_goals
DROP POLICY IF EXISTS "savings_goals_select" ON public.savings_goals;
DROP POLICY IF EXISTS "savings_goals_insert" ON public.savings_goals;
DROP POLICY IF EXISTS "savings_goals_update" ON public.savings_goals;
DROP POLICY IF EXISTS "savings_goals_delete" ON public.savings_goals;
CREATE POLICY "savings_goals_select" ON public.savings_goals FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY "savings_goals_insert" ON public.savings_goals FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "savings_goals_update" ON public.savings_goals FOR UPDATE TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "savings_goals_delete" ON public.savings_goals FOR DELETE TO authenticated USING ((SELECT auth.uid()) = user_id);

-- stock_holdings
DROP POLICY IF EXISTS "stock_holdings_select" ON public.stock_holdings;
DROP POLICY IF EXISTS "stock_holdings_insert" ON public.stock_holdings;
DROP POLICY IF EXISTS "stock_holdings_update" ON public.stock_holdings;
DROP POLICY IF EXISTS "stock_holdings_delete" ON public.stock_holdings;
CREATE POLICY "stock_holdings_select" ON public.stock_holdings FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY "stock_holdings_insert" ON public.stock_holdings FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "stock_holdings_update" ON public.stock_holdings FOR UPDATE TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "stock_holdings_delete" ON public.stock_holdings FOR DELETE TO authenticated USING ((SELECT auth.uid()) = user_id);

-- stock_transactions
DROP POLICY IF EXISTS "stock_transactions_select" ON public.stock_transactions;
DROP POLICY IF EXISTS "stock_transactions_insert" ON public.stock_transactions;
DROP POLICY IF EXISTS "stock_transactions_delete" ON public.stock_transactions;
CREATE POLICY "stock_transactions_select" ON public.stock_transactions FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY "stock_transactions_insert" ON public.stock_transactions FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "stock_transactions_delete" ON public.stock_transactions FOR DELETE TO authenticated USING ((SELECT auth.uid()) = user_id);

-- portfolio_targets
DROP POLICY IF EXISTS "Users can manage own portfolio_targets" ON public.portfolio_targets;
CREATE POLICY "Users can manage own portfolio_targets" ON public.portfolio_targets FOR ALL TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);

-- 외래키 인덱스
CREATE INDEX IF NOT EXISTS idx_assets_category_id ON public.assets (category_id);
CREATE INDEX IF NOT EXISTS idx_assets_user_id ON public.assets (user_id);
CREATE INDEX IF NOT EXISTS idx_budgets_category_id ON public.budgets (category_id);
CREATE INDEX IF NOT EXISTS idx_budgets_user_id ON public.budgets (user_id);
CREATE INDEX IF NOT EXISTS idx_expenses_budget_id ON public.expenses (budget_id);
CREATE INDEX IF NOT EXISTS idx_expenses_category_id ON public.expenses (category_id);
CREATE INDEX IF NOT EXISTS idx_expenses_user_id ON public.expenses (user_id);
CREATE INDEX IF NOT EXISTS idx_incomes_category_id ON public.incomes (category_id);
CREATE INDEX IF NOT EXISTS idx_incomes_user_id ON public.incomes (user_id);
CREATE INDEX IF NOT EXISTS idx_savings_goals_user_id ON public.savings_goals (user_id);
CREATE INDEX IF NOT EXISTS idx_stock_holdings_user_id ON public.stock_holdings (user_id);
