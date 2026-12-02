-- 회원가입 이메일 중복 확인 RPC 제거
-- check_email_exists는 SECURITY DEFINER로 auth.users를 조회하며 anon도 호출할 수 있어,
-- 로그인·CAPTCHA 없이 특정 이메일의 가입 여부를 대량으로 확인할 수 있었다.
-- 앱은 더 이상 이 함수를 쓰지 않는다 (가입 시 기존 이메일이어도 같은 안내 문구를 보여 줌).
-- (새 앱 배포 후 2026-12-02 운영 DB에 적용 완료)
-- ⚠️ 이 함수를 호출하는 이전 버전 앱이 배포돼 있는 동안 적용하면 회원가입의 "중복 확인" 버튼이 실패한다.
--    새 앱을 배포한 뒤에 적용할 것.

DROP FUNCTION IF EXISTS public.check_email_exists(text);
