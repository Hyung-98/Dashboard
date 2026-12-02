-- 30일 넘게 활동이 없는 체험(익명) 계정을 매일 삭제한다.
-- 활동 시각 = 가입·로그인·세션 갱신 중 가장 최근. 사용자 데이터는 ON DELETE CASCADE로 함께 삭제된다.
-- 정식 계정으로 전환한 사용자(is_anonymous = false)는 대상이 아니다.
CREATE EXTENSION IF NOT EXISTS pg_cron;

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.delete_inactive_anonymous_users(p_inactive_for INTERVAL DEFAULT INTERVAL '30 days')
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  deleted INTEGER;
BEGIN
  WITH stale AS (
    SELECT u.id
    FROM auth.users u
    LEFT JOIN auth.sessions s ON s.user_id = u.id
    WHERE u.is_anonymous
    GROUP BY u.id
    HAVING greatest(u.created_at, u.last_sign_in_at, max(s.updated_at), max(s.refreshed_at AT TIME ZONE 'UTC'))
           < now() - p_inactive_for
  )
  DELETE FROM auth.users u USING stale WHERE u.id = stale.id;
  GET DIAGNOSTICS deleted = ROW_COUNT;
  RETURN deleted;
END;
$$;

REVOKE ALL ON FUNCTION private.delete_inactive_anonymous_users(INTERVAL) FROM PUBLIC, anon, authenticated;

-- 매일 03:17 KST (18:17 UTC)
SELECT cron.schedule(
  'delete-inactive-anonymous-users',
  '17 18 * * *',
  $$SELECT private.delete_inactive_anonymous_users()$$
);
