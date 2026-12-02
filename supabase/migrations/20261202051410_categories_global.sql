-- (역사적 단계) categories를 전역 테이블로 전환. 이후 security_fixes에서 다시 사용자별로 분리한다.
-- 새 프로젝트에는 기존 데이터가 없으므로 중복 정리(dedupe) 단계는 생략했다.
DROP POLICY IF EXISTS "categories_select" ON categories;
DROP POLICY IF EXISTS "categories_insert" ON categories;
DROP POLICY IF EXISTS "categories_update" ON categories;
DROP POLICY IF EXISTS "categories_delete" ON categories;

ALTER TABLE categories DROP COLUMN IF EXISTS user_id;
ALTER TABLE categories ADD CONSTRAINT categories_name_type_key UNIQUE (name, type);

CREATE POLICY "categories_select" ON categories FOR SELECT TO authenticated USING (true);
CREATE POLICY "categories_insert" ON categories FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "categories_update" ON categories FOR UPDATE TO authenticated USING (true);
CREATE POLICY "categories_delete" ON categories FOR DELETE TO authenticated USING (true);
