/**
 * 고정 IP 프록시(Fixie 등) 설정 해석.
 * 토스는 허용 IP에서 온 호출만 받는데 Edge Function은 고정 IP가 없어서, 토스 호출만 이 프록시를 거친다.
 *
 * 🔒 프록시 주소에는 비밀번호가 들어 있으므로 Edge Function 비밀값(TOSS_PROXY_URL)에서만 읽고, 로그·응답에 남기지 않는다.
 * 🔒 HTTPS는 CONNECT 터널로 끝까지 암호화된 채 지나가므로 프록시 업체는 키·토큰·잔고 내용을 볼 수 없다.
 */

export interface ProxyConfig {
  /** 사용자 정보를 뺀 프록시 주소 (예: http://criterium.usefixie.com) */
  url: string;
  basicAuth?: { username: string; password: string };
}

/** "http://user:pass@host:port" → Deno.createHttpClient의 proxy 옵션. 비어 있거나 형식이 틀리면 null */
export function parseProxyUrl(raw: string | undefined | null): ProxyConfig | null {
  const value = (raw ?? "").trim();
  if (!value) return null;
  let u: URL;
  try {
    u = new URL(value);
  } catch {
    return null;
  }
  if ((u.protocol !== "http:" && u.protocol !== "https:") || !u.hostname) return null;
  const username = decodeURIComponent(u.username);
  const password = decodeURIComponent(u.password);
  const url = `${u.protocol}//${u.host}`;
  return username ? { url, basicAuth: { username, password } } : { url };
}
