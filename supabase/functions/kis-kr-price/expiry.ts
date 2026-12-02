const KIS_EXPIRY_RE = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/;
const FALLBACK_TTL_MS = 23 * 60 * 60 * 1000;

/**
 * KIS `access_token_token_expired`("YYYY-MM-DD HH:mm:ss")를 epoch ms로 바꾼다.
 * 값에 시간대 표기가 없지만 한국시간(KST, UTC+9) 기준이다. Edge Function 런타임은 UTC이므로
 * 그냥 Date로 파싱하면 실제보다 9시간 늦게 만료된다고 판단하게 된다.
 * 값이 없거나 형식이 다르면 지금부터 23시간 뒤로 본다 (KIS 토큰 유효기간 24시간보다 짧게).
 */
export function parseKisTokenExpiry(value: string | undefined, now: number): number {
  const m = value?.trim().match(KIS_EXPIRY_RE);
  if (!m) return now + FALLBACK_TTL_MS;
  const ms = Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}+09:00`);
  return Number.isFinite(ms) ? ms : now + FALLBACK_TTL_MS;
}
