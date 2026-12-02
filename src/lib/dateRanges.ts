import { toLocalDateKey } from "./date";

export interface DateKeyRange {
  from: string;
  to: string;
}

/** 현지 기준 1년 전 같은 날 ~ 오늘 (예산 사용액 조회용). */
export function lastYearRange(now: Date = new Date()): DateKeyRange {
  const from = new Date(now);
  from.setFullYear(from.getFullYear() - 1);
  return { from: toLocalDateKey(from), to: toLocalDateKey(now) };
}

/** 현지 기준 한 달 전 같은 날 ~ 오늘 (리포트 기본 기간). */
export function lastMonthRange(now: Date = new Date()): DateKeyRange {
  const from = new Date(now);
  from.setMonth(from.getMonth() - 1);
  return { from: toLocalDateKey(from), to: toLocalDateKey(now) };
}
