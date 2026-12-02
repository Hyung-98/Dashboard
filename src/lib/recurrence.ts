export type RecurrenceFrequency = "weekly" | "monthly";

/**
 * 반복 항목의 다음 발생일(YYYY-MM-DD).
 * - 매주: 7일 × interval
 * - 매월: interval개월 뒤 같은 날. 그 달에 없는 날이면 말일로 맞춘다 (1/31 → 2/28).
 *   Postgres의 `date + interval 'N months'`와 같은 규칙이라 DB의 자동 생성 작업과 결과가 일치한다.
 */
export function nextOccurrence(date: string, freq: RecurrenceFrequency | null, interval: number): string | null {
  if (!freq || !date) return null;
  const [y, m, d] = date.split("-").map(Number);
  if (!y || !m || !d) return null;

  if (freq === "weekly") {
    const t = new Date(Date.UTC(y, m - 1, d + 7 * interval));
    return t.toISOString().slice(0, 10);
  }

  const monthIndex = m - 1 + interval;
  const targetYear = y + Math.floor(monthIndex / 12);
  const targetMonth = ((monthIndex % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const t = new Date(Date.UTC(targetYear, targetMonth, Math.min(d, lastDay)));
  return t.toISOString().slice(0, 10);
}
