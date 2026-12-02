import { describe, it, expect } from "vitest";
import { parsePriceResponse, type StockQuotes } from "@/api/stockPrice";
import { valuateHolding, totalMarketValueKRW, formatStockMoney, unvaluedHoldingCount } from "./stockValuation";

const samsung = { symbol: "005930", market: "KR" as const, quantity: 30, average_buy_price: 68000 };
const apple = { symbol: "AAPL", market: "US" as const, quantity: 10, average_buy_price: 180 };

describe("parsePriceResponse", () => {
  const items = [samsung, apple];

  it("신규 응답(quotes)은 통화와 원화 환산가를 그대로 사용한다", () => {
    const quotes = parsePriceResponse(items, {
      quotes: {
        "KR:005930": { price: 72000, currency: "KRW", krwPrice: 72000 },
        "US:AAPL": { price: 230, currency: "USD", krwPrice: 322000 },
      },
    });
    expect(quotes["KR:005930"]).toEqual({ price: 72000, currency: "KRW", krwPrice: 72000 });
    expect(quotes["US:AAPL"]).toEqual({ price: 230, currency: "USD", krwPrice: 322000 });
  });

  it("구버전 응답(prices만)은 US 가격을 달러로 보고 원화 환산가는 null", () => {
    const quotes = parsePriceResponse(items, { prices: { "KR:005930": 72000, "US:AAPL": 230 } });
    expect(quotes["KR:005930"]).toEqual({ price: 72000, currency: "KRW", krwPrice: 72000 });
    expect(quotes["US:AAPL"]).toEqual({ price: 230, currency: "USD", krwPrice: null });
  });

  it("잘못된 값과 누락된 종목은 null", () => {
    const quotes = parsePriceResponse(items, {
      quotes: { "US:AAPL": { price: -1, currency: "USD", krwPrice: "x" } },
    });
    expect(quotes["US:AAPL"]).toEqual({ price: null, currency: "USD", krwPrice: null });
    expect(quotes["KR:005930"]).toEqual({ price: null, currency: "KRW", krwPrice: null });
  });
});

describe("valuateHolding", () => {
  const quotes: StockQuotes = {
    "KR:005930": { price: 72000, currency: "KRW", krwPrice: 72000 },
    "US:AAPL": { price: 230, currency: "USD", krwPrice: 322000 },
  };

  it("KR 종목은 원화로 손익을 계산한다", () => {
    const v = valuateHolding(samsung, quotes);
    expect(v.currency).toBe("KRW");
    expect(v.marketValue).toBe(2_160_000);
    expect(v.marketValueKRW).toBe(2_160_000);
    expect(v.profit).toBe(120_000);
    expect(v.profitKRW).toBe(120_000);
    expect(v.profitPct).toBeCloseTo(5.88, 2);
  });

  it("US 종목은 달러 평균 매수가와 달러 현재가로 손익을 계산한다", () => {
    const v = valuateHolding(apple, quotes);
    expect(v.currency).toBe("USD");
    expect(v.currentPrice).toBe(230);
    expect(v.marketValue).toBe(2300);
    expect(v.profit).toBe(500);
    expect(v.profitPct).toBeCloseTo(27.78, 2);
    expect(v.marketValueKRW).toBe(3_220_000);
    expect(v.profitKRW).toBeCloseTo(700_000, 6);
  });

  it("US 종목에 원화 가격이 달러로 표시된 시세가 오면 손익을 계산하지 않는다", () => {
    const v = valuateHolding(apple, { "US:AAPL": { price: 322000, currency: "KRW", krwPrice: 322000 } });
    expect(v.currentPrice).toBeNull();
    expect(v.profit).toBeNull();
    expect(v.marketValueKRW).toBe(3_220_000);
  });

  it("환율이 없으면 원화 합계에서 제외된다", () => {
    const noFx: StockQuotes = { ...quotes, "US:AAPL": { price: 230, currency: "USD", krwPrice: null } };
    expect(valuateHolding(apple, noFx).profit).toBe(500);
    expect(totalMarketValueKRW([samsung, apple], noFx)).toBe(2_160_000);
  });

  it("시세·환율이 없어 평가하지 못한 종목 수를 센다", () => {
    const noFx: StockQuotes = { ...quotes, "US:AAPL": { price: 230, currency: "USD", krwPrice: null } };
    expect(unvaluedHoldingCount([samsung, apple], quotes)).toBe(0);
    expect(unvaluedHoldingCount([samsung, apple], noFx)).toBe(1);
    expect(unvaluedHoldingCount([samsung, apple], {})).toBe(2);
  });

  it("원화 합계는 KR + US 원화 환산값", () => {
    expect(totalMarketValueKRW([samsung, apple], quotes)).toBe(5_380_000);
  });

  it("시세가 없으면 모두 null", () => {
    const v = valuateHolding(apple, {});
    expect(v.currentPrice).toBeNull();
    expect(v.marketValueKRW).toBeNull();
    expect(v.profitPct).toBeNull();
  });
});

describe("formatStockMoney", () => {
  it("통화 기호를 붙인다", () => {
    expect(formatStockMoney(180.5, "USD")).toBe("$180.5");
    expect(formatStockMoney(68000, "KRW")).toMatch(/^68.000원$/);
  });
});
