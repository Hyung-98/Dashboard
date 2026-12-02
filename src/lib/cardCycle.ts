/**
 * 카드 결제일·이용 기간 계산 (DB의 public.asset_balances, private.process_card_payments와 같은 규칙).
 * 화면 미리보기용이다. 금액은 asset_balances 뷰 값을 쓴다.
 * 날짜는 모두 KST 현지 날짜 문자열(YYYY-MM-DD).
 */
export interface CardCycleSettings {
  /** 결제일 1–31. 그 달에 없으면 말일 */
  billingDay: number;
  /** 이용 기간 종료일 0–31. 0은 말일, 그 달에 없으면 말일 */
  cycleEndDay: number;
  /** 결제월 기준 몇 달 전에 이용 기간이 끝나는지 (0–2) */
  cycleEndMonthOffset: number;
}

export const DEFAULT_CARD_CYCLE: Omit<CardCycleSettings, "billingDay"> = {
  cycleEndDay: 0,
  cycleEndMonthOffset: 1,
};

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function daysInMonth(year: number, month0: number): number {
  return new Date(year, month0 + 1, 0).getDate();
}

/** year, month0(0–11)을 정규화해 날짜 문자열로 만든다. day가 그 달에 없으면 말일. */
function clampedDate(year: number, month0: number, day: number): string {
  const d = new Date(year, month0, 1);
  const y = d.getFullYear();
  const m = d.getMonth();
  const last = daysInMonth(y, m);
  return `${y}-${pad(m + 1)}-${pad(Math.min(day, last))}`;
}

function parts(key: string): { y: number; m0: number; d: number } {
  const [y = 1970, m = 1, d = 1] = key.slice(0, 10).split("-").map(Number);
  return { y, m0: m - 1, d };
}

/** 그 달(billingMonthKey가 속한 달)의 결제일 */
export function billingDateInMonth(billingMonthKey: string, billingDay: number): string {
  const { y, m0 } = parts(billingMonthKey);
  return clampedDate(y, m0, billingDay);
}

/** 결제일(billingDate)에 내는 이용 기간 [start, end] */
export function cyclePeriodFor(
  billingDate: string,
  settings: Pick<CardCycleSettings, "cycleEndDay" | "cycleEndMonthOffset">
): { start: string; end: string } {
  const { y, m0 } = parts(billingDate);
  const endFor = (monthShift: number) => {
    const em = m0 - settings.cycleEndMonthOffset + monthShift;
    return settings.cycleEndDay === 0
      ? clampedDate(y, em, 31)
      : clampedDate(y, em, settings.cycleEndDay);
  };
  const end = endFor(0);
  const prevEnd = parts(endFor(-1));
  const start = new Date(prevEnd.y, prevEnd.m0, prevEnd.d + 1);
  return { start: `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`, end };
}

/** today 이후(오늘 포함) 첫 결제일 */
export function nextBillingDate(today: string, billingDay: number): string {
  const { y, m0 } = parts(today);
  const thisMonth = clampedDate(y, m0, billingDay);
  return thisMonth >= today ? thisMonth : clampedDate(y, m0 + 1, billingDay);
}

/** 같은 달에 끝나는 이용 기간은 결제일 전에 끝나야 한다 (DB CHECK와 같음) */
export function isValidCardCycle(settings: CardCycleSettings): boolean {
  const { billingDay, cycleEndDay, cycleEndMonthOffset } = settings;
  if (!Number.isInteger(billingDay) || billingDay < 1 || billingDay > 31) return false;
  if (!Number.isInteger(cycleEndDay) || cycleEndDay < 0 || cycleEndDay > 31) return false;
  if (!Number.isInteger(cycleEndMonthOffset) || cycleEndMonthOffset < 0 || cycleEndMonthOffset > 2) return false;
  if (cycleEndMonthOffset === 0) return cycleEndDay >= 1 && cycleEndDay < billingDay;
  return true;
}

/** "12월 14일" */
export function monthDayLabel(key: string): string {
  const { m0, d } = parts(key);
  return `${m0 + 1}월 ${d}일`;
}
