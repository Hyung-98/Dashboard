import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { parseAuthRedirectError } from "@/lib/authRedirect";

const url = import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!url || !anonKey) {
  throw new Error("Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY");
}

/**
 * 만료·재사용된 이메일 링크로 돌아온 경우(#error=...) 메시지를 보관하고 URL에서 지운다.
 * 지우지 않으면 HashRouter가 "#error=..."를 경로로 해석하고, 사용자는 아무 안내 없이 로그인 화면만 보게 된다.
 * Supabase 클라이언트가 URL을 읽기 전에 처리한다.
 */
let _authRedirectError: string | null = null;
if (typeof window !== "undefined") {
  _authRedirectError = parseAuthRedirectError(window.location.hash);
  if (_authRedirectError) {
    window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
  }
}

/** 이메일 링크 오류 메시지 (없으면 null). */
export function getAuthRedirectError(): string | null {
  return _authRedirectError;
}

/** 한 번 보여 준 뒤에는 지워서 이후 로그아웃 등으로 로그인 화면이 다시 떠도 반복되지 않게 한다. */
export function clearAuthRedirectError(): void {
  _authRedirectError = null;
}

export const supabase = createClient<Database>(url, anonKey);

/**
 * 모듈 레벨에서 PASSWORD_RECOVERY 이벤트를 캡처.
 * Supabase 클라이언트 초기화 시 URL 토큰을 처리하면서 발생하는 이벤트가
 * React useEffect 내 onAuthStateChange 리스너보다 먼저 발생할 수 있으므로,
 * 모듈 로드 시점에 즉시 구독하여 이벤트 유실을 방지한다.
 */
let _passwordRecoveryDetected = false;
supabase.auth.onAuthStateChange((event) => {
  if (event === "PASSWORD_RECOVERY") {
    _passwordRecoveryDetected = true;
  }
});

/** PASSWORD_RECOVERY 플래그를 읽고 초기화한다. */
export function consumePasswordRecoveryFlag(): boolean {
  const value = _passwordRecoveryDetected;
  _passwordRecoveryDetected = false;
  return value;
}

/** Returns the current user id for RLS. Uses getSession() so the id matches the JWT sent with the next request. */
export async function getCurrentUserId(): Promise<string | null> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  return session?.user?.id ?? null;
}
