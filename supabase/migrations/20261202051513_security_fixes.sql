-- 보안 수정
-- 1) categories를 사용자별로 분리하고 RLS로 본인 행만 허용 (익명 사용자 포함)
-- 2) KIS 토큰 갱신 함수는 Edge Function(service_role)만 호출 가능
-- 새 프로젝트: 기존 데이터가 없으므로 데이터 이관 단계는 생략하고 최종 스키마·정책만 적용
ALTER TABLE categories ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE categories DROP CONSTRAINT IF EXISTS categories_name_type_key;
DELETE FROM categories WHERE user_id IS NULL;

ALTER TABLE categories
  ALTER COLUMN user_id SET DEFAULT auth.uid(),
  ALTER COLUMN user_id SET NOT NULL;

ALTER TABLE categories
  ADD CONSTRAINT categories_user_name_type_key UNIQUE (user_id, name, type);

DROP POLICY IF EXISTS "categories_select" ON categories;
DROP POLICY IF EXISTS "categories_insert" ON categories;
DROP POLICY IF EXISTS "categories_update" ON categories;
DROP POLICY IF EXISTS "categories_delete" ON categories;

CREATE POLICY "categories_select" ON categories
  FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY "categories_insert" ON categories
  FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "categories_update" ON categories
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "categories_delete" ON categories
  FOR DELETE TO authenticated USING ((SELECT auth.uid()) = user_id);

REVOKE ALL ON FUNCTION public.kis_try_claim_token_refresh(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.kis_try_claim_token_refresh(TEXT) TO service_role;
