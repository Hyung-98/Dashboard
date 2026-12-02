export type RecurrenceFrequency = "weekly" | "monthly";

/**
 * 원본 날짜(anchor)로부터 k번째 발생일(YYYY-MM-DD).
 * - 매주: 7일 × interval × k
 * - 매월: interval × k개월 뒤 같은 날. 그 달에 없는 날이면 말일로 맞춘다 (1/31 → 2/28 → 3/31).
 *   Postgres의 `date + interval 'N months'`와 같은 규칙이라 DB의 자동 생성 작업(private.recurrence_date)과 결과가 일치한다.
 */
export function occurrenceAt(anchor: string, freq: RecurrenceFrequency, interval: number, k: number): string | null {
  const [y, m, d] = anchor.split("-").map(Number);
  if (!y || !m || !d) return null;

  if (freq === "weekly") {
    return new Date(Date.UTC(y, m - 1, d + 7 * interval * k)).toISOString().slice(0, 10);
  }

  const monthIndex = m - 1 + interval * k;
  const targetYear = y + Math.floor(monthIndex / 12);
  const targetMonth = ((monthIndex % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  return new Date(Date.UTC(targetYear, targetMonth, Math.min(d, lastDay))).toISOString().slice(0, 10);
}

/** 반복 항목의 다음 발생일(원본 날짜 다음 첫 발생일). */
export function nextOccurrence(date: string, freq: RecurrenceFrequency | null, interval: number): string | null {
  if (!freq || !date) return null;
  return occurrenceAt(date, freq, interval, 1);
}

/** after보다 뒤인 첫 발생일. */
export function firstOccurrenceAfter(
  anchor: string,
  freq: RecurrenceFrequency,
  interval: number,
  after: string
): string | null {
  for (let k = 1; k <= 10000; k++) {
    const d = occurrenceAt(anchor, freq, interval, k);
    if (d === null) return null;
    if (d > after) return d;
  }
  return null;
}

export interface RecurrenceSchedule {
  occurred_at: string;
  recurrence_frequency: RecurrenceFrequency | null;
  recurrence_interval: number | null;
  next_occurrence: string | null;
}

/**
 * 저장할 다음 발생일.
 * - 새 항목(또는 반복을 처음 켠 항목): 원본 날짜 다음 첫 발생일. 과거 날짜면 자동 생성 작업이 빠진 날짜까지 채운다.
 * - 수정: 날짜·주기·간격이 그대로면 기존 값을 유지한다 (이미 만든 항목을 다시 만들지 않도록).
 *   일정이 바뀌면 오늘 이후 첫 발생일부터 새 일정으로 만든다.
 */
export function resolveNextOccurrence(
  next: Omit<RecurrenceSchedule, "next_occurrence">,
  previous: RecurrenceSchedule | null | undefined,
  today: string
): string | null {
  const freq = next.recurrence_frequency;
  const interval = next.recurrence_interval ?? 1;
  if (!freq || !next.occurred_at) return null;
  // 새 항목이거나, 반복이 아니던 항목에 반복을 처음 켠 경우: 아직 만든 항목이 없으므로 원본 다음 날짜부터
  if (!previous || !previous.recurrence_frequency) return nextOccurrence(next.occurred_at, freq, interval);

  const unchanged =
    previous.occurred_at === next.occurred_at &&
    previous.recurrence_frequency === freq &&
    (previous.recurrence_interval ?? 1) === interval;
  if (unchanged && previous.next_occurrence) return previous.next_occurrence;

  return firstOccurrenceAfter(next.occurred_at, freq, interval, today);
}

/** 한국 시간 기준 오늘(YYYY-MM-DD). 자동 생성 작업과 같은 기준. */
export function todayInSeoul(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(now);
}
