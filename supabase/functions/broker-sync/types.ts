/** 증권사에서 가져온 계좌 하나 (broker_apply_sync에 그대로 넘긴다) */
export interface SyncAccount {
  /** 계좌번호 뒤 4자리 (겹치면 더 길게) — 원문은 저장하지 않는다 */
  account: string;
  /** 원화 예수금 (외화 예수금은 원화로 바꿀 수 있을 때만 더한다) */
  cash: number;
  holdings: SyncHolding[];
}

export interface SyncHolding {
  market: "KR" | "US";
  symbol: string;
  name: string | null;
  quantity: number;
  /** 국내는 원, 미국은 달러 */
  average_buy_price: number;
}

export interface SyncResult {
  accounts: SyncAccount[];
  /** 화면에 알릴 주의 사항 코드 */
  warnings: string[];
}

/** 화면과 로그에 남기는 짧은 오류 코드. 증권사 응답 원문은 담지 않는다. */
export type SyncErrorCode =
  | "not_configured"
  | "auth_failed"
  /** 토스: 허용 IP 목록에 없는 곳에서 불렀다 (403) */
  | "ip_not_allowed"
  | "rate_limited"
  | "upstream_error"
  | "incomplete"
  | "cooldown"
  | "not_supported";

export class SyncError extends Error {
  constructor(public readonly code: SyncErrorCode) {
    super(code);
  }
}

/** 문자열·숫자·콤마가 섞여 오는 금액·수량을 숫자로 */
export function toNumber(value: unknown): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : NaN;
  if (typeof value === "string") {
    const n = Number(value.replace(/,/g, "").trim());
    return value.trim() === "" ? NaN : n;
  }
  return NaN;
}

/** 계좌번호들을 겹치지 않는 가장 짧은 꼬리(최소 4자리)로 바꾼다 */
export function accountLabels(accountNumbers: string[]): string[] {
  const digits = accountNumbers.map((a) => a.replace(/\D/g, ""));
  for (let len = 4; len <= Math.max(4, ...digits.map((d) => d.length)); len++) {
    const labels = digits.map((d) => d.slice(-len));
    if (new Set(labels).size === labels.length) return labels;
  }
  return digits.map((d, i) => `${d.slice(-4)}-${i + 1}`);
}

/** 같은 계좌 안의 같은 종목은 수량을 더하고 평균 단가를 가중 평균한다 (DB 유니크 키와 맞춘다) */
export function mergeHoldings(holdings: SyncHolding[]): SyncHolding[] {
  const map = new Map<string, SyncHolding>();
  for (const h of holdings) {
    const key = `${h.market}:${h.symbol}`;
    const prev = map.get(key);
    if (!prev) {
      map.set(key, { ...h });
      continue;
    }
    const qty = prev.quantity + h.quantity;
    map.set(key, {
      ...prev,
      quantity: qty,
      average_buy_price: qty > 0 ? (prev.average_buy_price * prev.quantity + h.average_buy_price * h.quantity) / qty : 0,
    });
  }
  return [...map.values()];
}
