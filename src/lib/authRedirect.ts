/**
 * 이메일 링크(비밀번호 재설정·가입 확인)가 만료됐거나 이미 사용된 경우 Supabase는
 * `#error=access_denied&error_code=otp_expired&error_description=...` 형태로 앱에 돌려보낸다.
 * 이 값을 사용자에게 보여 줄 한글 메시지로 바꾼다. 오류가 없으면 null.
 */
export function parseAuthRedirectError(hash: string): string | null {
  const raw = hash.replace(/^#\/?/, "");
  if (!raw) return null;
  const params = new URLSearchParams(raw);
  const error = params.get("error");
  const code = params.get("error_code");
  if (!error && !code) return null;

  if (code === "otp_expired") {
    return "이메일 링크가 만료되었거나 이미 사용되었습니다. 비밀번호 찾기에서 링크를 다시 요청해 주세요.";
  }
  const description = params.get("error_description");
  return description
    ? `이메일 링크를 처리하지 못했습니다: ${description}`
    : "이메일 링크를 처리하지 못했습니다. 다시 시도해 주세요.";
}
