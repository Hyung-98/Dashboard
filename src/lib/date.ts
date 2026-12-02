/** 현지 시간대 기준 YYYY-MM-DD. toISOString()은 UTC로 바꾸므로 KST에서는 날짜가 하루 밀릴 수 있다. */
export function toLocalDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** 현지 기준 그 달 1일 (YYYY-MM-DD). */
export function monthStartKey(d: Date = new Date()): string {
  return toLocalDateKey(new Date(d.getFullYear(), d.getMonth(), 1));
}

/** ISO 주 시작(월요일) 날짜. occurred_at 앞 10자리(YYYY-MM-DD)를 기준으로 계산한다. */
export function weekStartKey(occurredAt: string): string {
  const d = new Date(occurredAt.slice(0, 10) + "T12:00:00");
  const dow = d.getDay();
  return toLocalDateKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - (dow === 0 ? 6 : dow - 1)));
}
