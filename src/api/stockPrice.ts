/**
 * Stock price service: current price by symbol + market.
 * All markets (KR, US) use KIS API via Supabase Edge Function kis-kr-price.
 *
 * 통화 규칙
 * - KR: price는 원(KRW).
 * - US: price는 달러(USD). Edge Function이 환율(t_rate)을 받으면 krwPrice에 원화 환산가를 함께 내려준다.
 * 화면별 표시(달러)와 합산(원화)이 섞이지 않도록 항상 StockQuote의 currency/krwPrice를 기준으로 계산한다.
 */

export type StockMarket = "KR" | "US";
export type QuoteCurrency = "KRW" | "USD";

export interface StockQuote {
  /** 해당 시장 통화 기준 현재가 (KR=원, US=달러). 조회 실패 시 null */
  price: number | null;
  currency: QuoteCurrency;
  /** 원화 환산 현재가. 환율을 모르면 null */
  krwPrice: number | null;
}

export type StockQuotes = Record<string, StockQuote>;

/** Key for caching: market:symbol */
export function priceKey(market: StockMarket, symbol: string): string {
  return `${market}:${symbol}`;
}

export function marketCurrency(market: StockMarket): QuoteCurrency {
  return market === "US" ? "USD" : "KRW";
}

function toPrice(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;
}

function emptyQuote(market: StockMarket): StockQuote {
  return { price: null, currency: marketCurrency(market), krwPrice: null };
}

interface RawQuote {
  price?: unknown;
  currency?: unknown;
  krwPrice?: unknown;
}

interface PriceResponse {
  quotes?: Record<string, RawQuote>;
  prices?: Record<string, unknown>;
  errors?: Record<string, string>;
  error?: string;
}

/**
 * Edge Function 응답을 StockQuote로 변환한다.
 * - 신규 응답: quotes 사용.
 * - 구버전 응답(prices만 있음): KR은 원화, US는 달러 가격으로 간주하고 원화 환산가는 알 수 없으므로 null.
 */
export function parsePriceResponse(
  items: { symbol: string; market: StockMarket }[],
  data: PriceResponse | undefined
): StockQuotes {
  const result: StockQuotes = {};
  for (const item of items) {
    const key = priceKey(item.market, item.symbol.trim());
    const outKey = priceKey(item.market, item.symbol);
    const raw = data?.quotes?.[key];
    if (raw) {
      const currency: QuoteCurrency =
        raw.currency === "USD" || raw.currency === "KRW" ? raw.currency : marketCurrency(item.market);
      const price = toPrice(raw.price);
      const krwPrice = currency === "KRW" ? price : toPrice(raw.krwPrice);
      result[outKey] = { price, currency, krwPrice };
      continue;
    }
    const legacy = toPrice(data?.prices?.[key]);
    result[outKey] = {
      price: legacy,
      currency: marketCurrency(item.market),
      krwPrice: item.market === "KR" ? legacy : null,
    };
  }
  return result;
}

/**
 * Fetch current quotes for multiple holdings in a single batch request.
 * Returns a map of priceKey -> StockQuote (price null if unavailable).
 */
export async function getCurrentPrices(
  items: { symbol: string; market: StockMarket; exchange?: string }[]
): Promise<StockQuotes> {
  const failAll = (): StockQuotes =>
    Object.fromEntries(items.map((i) => [priceKey(i.market, i.symbol), emptyQuote(i.market)]));

  if (items.length === 0) {
    return {};
  }

  const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/kis-kr-price`;

  try {
    // Edge Function은 로그인한 사용자 세션만 허용한다 (공개 anon 키로는 호출 불가).
    // 순수 계산 함수(parsePriceResponse 등)를 쓰는 테스트가 Supabase 클라이언트를 로드하지 않도록 지연 import.
    const { supabase } = await import("@/lib/supabase");
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.access_token) {
      return failAll();
    }

    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({
        items: items.map((i) => ({
          symbol: i.symbol.trim(),
          market: i.market,
          exchange: i.exchange,
        })),
      }),
    });

    let data: PriceResponse | undefined;
    try {
      data = (await res.json()) as PriceResponse;
    } catch {
      console.error("[kis-kr-price] invalid JSON response");
      return failAll();
    }

    if (!res.ok) {
      console.error("[kis-kr-price]", data?.error ?? `HTTP ${res.status}`);
      return failAll();
    }

    if (data?.errors && Object.keys(data.errors).length > 0) {
      console.error("[kis-kr-price] errors:", data.errors);
    }

    return parsePriceResponse(items, data);
  } catch (e) {
    console.error("[kis-kr-price]", e);
    return failAll();
  }
}
