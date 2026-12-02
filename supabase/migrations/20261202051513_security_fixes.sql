-- 보안 수정
-- 1) 카테고리를 사용자별로 전환
--    공용 카테고리는 로그인 사용자 누구나 수정·삭제할 수 있었고, 지출·수입·예산이 ON DELETE CASCADE로
--    연결돼 있어 한 사용자가 카테고리를 지우면 모든 사용자의 데이터가 함께 삭제됐다.
--    → 기존 공용 카테고리를 사용자마다 복사해 연결을 옮기고, 본인 카테고리만 접근하도록 RLS를 바꾼다.
-- 2) KIS 토큰 갱신 함수(SECURITY DEFINER)를 anon/authenticated가 호출하지 못하도록 권한 회수.

------------------------------------------------------------------------------
-- 1) 사용자별 카테고리
------------------------------------------------------------------------------

ALTER TABLE categories ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE;

-- 전역 (name, type) 유일 제약 제거 → 사용자별 (user_id, name, type) 유일 제약으로 교체
ALTER TABLE categories DROP CONSTRAINT IF EXISTS categories_name_type_key;

-- 카테고리를 쓰는 데이터가 있는 사용자마다 공용 카테고리 전체를 복사한다.
-- (데이터가 없는 사용자는 앱이 처음 화면을 열 때 기본 카테고리를 자동으로 만든다)
CREATE TEMP TABLE category_owner_map AS
WITH owners AS (
  SELECT user_id FROM expenses WHERE user_id IS NOT NULL
  UNION SELECT user_id FROM incomes WHERE user_id IS NOT NULL
  UNION SELECT user_id FROM budgets WHERE user_id IS NOT NULL
  UNION SELECT user_id FROM assets WHERE user_id IS NOT NULL
)
SELECT o.user_id, c.id AS old_id, gen_random_uuid() AS new_id
FROM owners o
CROSS JOIN categories c
WHERE c.user_id IS NULL
  AND EXISTS (SELECT 1 FROM auth.users u WHERE u.id = o.user_id);

INSERT INTO categories (id, name, type, user_id)
SELECT m.new_id, c.name, c.type, m.user_id
FROM category_owner_map m
JOIN categories c ON c.id = m.old_id;

UPDATE expenses t SET category_id = m.new_id
FROM category_owner_map m WHERE t.user_id = m.user_id AND t.category_id = m.old_id;

UPDATE incomes t SET category_id = m.new_id
FROM category_owner_map m WHERE t.user_id = m.user_id AND t.category_id = m.old_id;

UPDATE budgets t SET category_id = m.new_id
FROM category_owner_map m WHERE t.user_id = m.user_id AND t.category_id = m.old_id;

UPDATE assets t SET category_id = m.new_id
FROM category_owner_map m WHERE t.user_id = m.user_id AND t.category_id = m.old_id;

-- 소유자가 없는 기존 공용 카테고리 삭제.
-- (user_id가 NULL인 지출·수입·예산이 있으면 CASCADE로 함께 지워진다. 적용 시점 운영 DB에는 0건이었음)
DROP TABLE category_owner_map;

DELETE FROM categories WHERE user_id IS NULL;

ALTER TABLE categories
  ALTER COLUMN user_id SET DEFAULT auth.uid(),
  ALTER COLUMN user_id SET NOT NULL;

ALTER TABLE categories
  ADD CONSTRAINT categories_user_name_type_key UNIQUE (user_id, name, type);

-- RLS: 본인 카테고리만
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

------------------------------------------------------------------------------
-- 2) KIS 토큰 갱신 함수 권한 회수 (Edge Function은 service_role로 호출)
------------------------------------------------------------------------------

REVOKE ALL ON FUNCTION public.kis_try_claim_token_refresh(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.kis_try_claim_token_refresh(TEXT) TO service_role;
