/** 원화 금액 표시: 1234567 → "1,234,567원" */
export function won(value: number): string {
  return `${Math.round(value).toLocaleString("ko-KR")}원`;
}

/** 부호를 붙인 원화 금액: +1,000원 / −1,000원 / 0원 */
export function signedWon(value: number): string {
  if (value === 0) return won(0);
  return `${value > 0 ? "+" : "−"}${won(Math.abs(value))}`;
}

/** 증감 색 클래스: 플러스는 빨강(is-plus), 마이너스는 파랑(is-minus) */
export function toneClass(value: number): "is-plus" | "is-minus" | undefined {
  return value > 0 ? "is-plus" : value < 0 ? "is-minus" : undefined;
}

/** "2026-12-01" → "12월 1일" (연도가 올해와 다르면 "2025년 12월 1일") */
export function shortDate(key: string, now: Date = new Date()): string {
  const [y, m, d] = key.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return key;
  return y === now.getFullYear() ? `${m}월 ${d}일` : `${y}년 ${m}월 ${d}일`;
}

/** 조회 기간 문구: "12월 1일부터 12월 18일까지" / 한쪽만 있으면 그에 맞게 / 없으면 "전체 기간" */
export function periodPhrase(from: string | null | undefined, to: string | null | undefined): string {
  if (from && to) return `${shortDate(from)}부터 ${shortDate(to)}까지`;
  if (from) return `${shortDate(from)}부터`;
  if (to) return `${shortDate(to)}까지`;
  return "전체 기간";
}
