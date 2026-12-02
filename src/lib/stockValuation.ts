import { priceKey, marketCurrency, type QuoteCurrency, type StockQuotes } from "@/api/stockPrice";
import type { StockHolding } from "@/types/domain";

/**
 * 보유 종목 평가 결과.
 * - 현재가·평가금액·손익은 평균 매수가와 같은 통화(KR=원, US=달러)로 계산한다.
 * - 합계·비중처럼 여러 종목을 더하는 값은 반드시 원화(marketValueKRW)를 쓴다.
 */
export interface HoldingValuation {
  currency: QuoteCurrency;
  /** 시장 통화 기준 현재가 */
  currentPrice: number | null;
  /** 시장 통화 기준 평가금액 */
  marketValue: number | null;
  /** 원화 환산 평가금액 (환율 미확인 시 null) */
  marketValueKRW: number | null;
  /** 시장 통화 기준 매수원가 */
  costBasis: number;
  /** 시장 통화 기준 손익 */
  profit: number | null;
  /** 원화 환산 손익 (환율 미확인 시 null) */
  profitKRW: number | null;
  /** 수익률 (%) */
  profitPct: number | null;
}

type HoldingLike = Pick<StockHolding, "symbol" | "market" | "quantity" | "average_buy_price">;

export function valuateHolding(holding: HoldingLike, quotes: StockQuotes): HoldingValuation {
  const quote = quotes[priceKey(holding.market, holding.symbol)];
  const currency = marketCurrency(holding.market);
  const quantity = Number(holding.quantity);
  const costBasis = quantity * Number(holding.average_buy_price);

  // 시세 통화가 보유 종목 통화와 다르면 (예상 밖 응답) 손익 계산을 하지 않는다.
  const currentPrice = quote && quote.currency === currency ? quote.price : null;
  const marketValue = currentPrice != null ? currentPrice * quantity : null;
  const marketValueKRW = quote?.krwPrice != null ? quote.krwPrice * quantity : null;
  const profit = marketValue != null ? marketValue - costBasis : null;
  const profitPct = profit != null && costBasis > 0 ? (profit / costBasis) * 100 : null;

  let profitKRW: number | null = null;
  if (profit != null) {
    if (currency === "KRW") profitKRW = profit;
    else if (marketValue && marketValueKRW != null) profitKRW = profit * (marketValueKRW / marketValue);
  }

  return { currency, currentPrice, marketValue, marketValueKRW, costBasis, profit, profitKRW, profitPct };
}

/** 원화 환산이 가능한 종목들의 평가금액 합계 (원). */
export function totalMarketValueKRW(holdings: HoldingLike[], quotes: StockQuotes): number {
  return holdings.reduce((sum, h) => sum + (valuateHolding(h, quotes).marketValueKRW ?? 0), 0);
}

export function formatStockMoney(value: number, currency: QuoteCurrency): string {
  const str = value.toLocaleString(undefined, { maximumFractionDigits: 2 });
  return currency === "USD" ? `$${str}` : `${str}원`;
}

/** 시세나 환율이 없어 평가하지 못한 종목 수 (totalMarketValueKRW는 이 종목을 0원으로 더한다) */
export function unvaluedHoldingCount(holdings: HoldingLike[], quotes: StockQuotes): number {
  return holdings.filter((h) => valuateHolding(h, quotes).marketValueKRW == null).length;
}
