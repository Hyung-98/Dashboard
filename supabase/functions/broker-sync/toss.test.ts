import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  TOSS_ALLOWED_PATHS,
  TOSS_BASE_URL,
  buildTossResult,
  fetchTossSync,
  parseTossAccounts,
  parseTossBuyingPower,
  parseTossHoldings,
  parseTossUsdKrw,
  type TossDeps,
} from "./toss";
import { SyncError } from "./types";

/** 공식 문서 예시(withHoldings)와 같은 모양 */
const holdingsBody = (items: unknown[]) => ({
  result: {
    totalPurchaseAmount: { krw: "0", usd: null },
    marketValue: { amount: { krw: "0", usd: null }, amountAfterCost: { krw: "0", usd: null } },
    items,
  },
});
const samsung = {
  symbol: "005930",
  name: "삼성전자",
  marketCountry: "KR",
  currency: "KRW",
  quantity: "100",
  lastPrice: "72000",
  averagePurchasePrice: "65000",
};
const apple = {
  symbol: "aapl",
  name: "Apple Inc.",
  marketCountry: "US",
  currency: "USD",
  quantity: "0.5",
  lastPrice: "178.5",
  averagePurchasePrice: "155.3",
};

describe("토스 응답 매핑", () => {
  it("계좌: 종합매매(BROKERAGE)만, accountSeq를 헤더 값으로", () => {
    expect(
      parseTossAccounts({
        result: [
          { accountNo: "12345678901", accountSeq: 1, accountType: "BROKERAGE" },
          { accountNo: "99999999999", accountSeq: 2, accountType: "PENSION_SAVINGS" },
        ],
      })
    ).toEqual([{ seq: "1", accountNo: "12345678901" }]);
    expect(parseTossAccounts({ result: [] })).toEqual([]);
  });

  it("계좌: 모양이 다르면 incomplete", () => {
    expect(() => parseTossAccounts({})).toThrow(SyncError);
    expect(() => parseTossAccounts({ result: {} })).toThrow(SyncError);
    expect(() => parseTossAccounts({ result: [{ accountNo: "1", accountType: "BROKERAGE" }] })).toThrow(SyncError);
  });

  it("보유 종목: 국내는 원, 미국은 달러 평균 매입가, 소수점 수량, 수량 0은 건너뜀", () => {
    expect(parseTossHoldings(holdingsBody([samsung, apple, { ...samsung, symbol: "000660", quantity: "0" }]))).toEqual({
      skippedOtherMarket: false,
      holdings: [
        { market: "KR", symbol: "005930", name: "삼성전자", quantity: 100, average_buy_price: 65000 },
        { market: "US", symbol: "AAPL", name: "Apple Inc.", quantity: 0.5, average_buy_price: 155.3 },
      ],
    });
  });

  it("보유 종목: 빈 잔고", () => {
    expect(parseTossHoldings(holdingsBody([]))).toEqual({ holdings: [], skippedOtherMarket: false });
  });

  it("보유 종목: 국내·미국 외 시장은 건너뛰고 알린다", () => {
    const r = parseTossHoldings(holdingsBody([{ ...apple, marketCountry: "JP", currency: "JPY" }]));
    expect(r).toEqual({ holdings: [], skippedOtherMarket: true });
  });

  it("보유 종목: items가 없거나 숫자·통화가 이상하면 incomplete", () => {
    expect(() => parseTossHoldings({ result: {} })).toThrow(SyncError);
    expect(() => parseTossHoldings({ error: { code: "internal-error" } })).toThrow(SyncError);
    expect(() => parseTossHoldings(holdingsBody([{ ...samsung, quantity: "x" }]))).toThrow(SyncError);
    // 미국 종목인데 원화로 오면 단위를 믿을 수 없다
    expect(() => parseTossHoldings(holdingsBody([{ ...apple, currency: "KRW" }]))).toThrow(SyncError);
  });

  it("매수 가능 금액: 통화가 맞아야 한다", () => {
    expect(parseTossBuyingPower({ result: { currency: "KRW", cashBuyingPower: "5000000" } }, "KRW")).toBe(5_000_000);
    expect(parseTossBuyingPower({ result: { currency: "USD", cashBuyingPower: "3500.5" } }, "USD")).toBe(3500.5);
    expect(() => parseTossBuyingPower({ result: { currency: "USD", cashBuyingPower: "1" } }, "KRW")).toThrow(SyncError);
    expect(() => parseTossBuyingPower({ result: { currency: "KRW" } }, "KRW")).toThrow(SyncError);
  });

  it("환율: USD→KRW 매매기준율, 아니면 null", () => {
    expect(parseTossUsdKrw({ result: { baseCurrency: "USD", quoteCurrency: "KRW", rate: "1380.5", midRate: "1375" } })).toBe(1375);
    expect(parseTossUsdKrw({ result: { baseCurrency: "KRW", quoteCurrency: "USD", midRate: "0.0007" } })).toBeNull();
    expect(parseTossUsdKrw({})).toBeNull();
  });

  it("달러 예수금은 환율이 있으면 원화로 더하고, 없으면 빼고 알린다", () => {
    const acc = { accountNo: "12345678901", holdings: [], krwCash: 1000, usdCash: 10 };
    expect(buildTossResult([acc], 1400)).toEqual({ accounts: [{ account: "8901", cash: 15_000, holdings: [] }], warnings: [] });
    expect(buildTossResult([acc], null)).toEqual({
      accounts: [{ account: "8901", cash: 1000, holdings: [] }],
      warnings: ["usd_cash_omitted"],
    });
  });
});

describe("조회 전용", () => {
  it("허용 경로에 주문 경로가 없다", () => {
    expect(TOSS_ALLOWED_PATHS.every((p) => !/order|conditional/i.test(p))).toBe(true);
    const src = readFileSync(resolve(process.cwd(), "supabase/functions/broker-sync/toss.ts"), "utf8");
    expect(src).not.toMatch(/\/orders|conditional-orders|\/modify|\/cancel/i);
    expect(src).not.toMatch(/method:\s*"(PUT|PATCH|DELETE)"/);
  });
});

/** 가짜 토스 서버: 경로별 응답을 차례로 돌려준다 */
function fakeToss(routes: Record<string, Array<{ status?: number; body?: unknown }>>) {
  const calls: { path: string; method: string; query: string; headers: Record<string, string>; body?: string }[] = [];
  const fetchFn = vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    expect(url.origin).toBe(new URL(TOSS_BASE_URL).origin);
    calls.push({
      path: url.pathname,
      method: init?.method ?? "GET",
      query: url.search,
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: init?.body ? String(init.body) : undefined,
    });
    const next = routes[url.pathname]?.shift();
    if (!next) throw new Error(`unexpected call ${url.pathname}`);
    return new Response(JSON.stringify(next.body ?? {}), { status: next.status ?? 200 });
  });
  return { fetchFn, calls };
}

function deps(fetchFn: typeof fetch, cached: string | null = "cached-token"): TossDeps & { store: { token: string | null } } {
  const store = { token: cached };
  return {
    store,
    fetch: fetchFn,
    clientId: "id",
    clientSecret: "secret",
    getCachedToken: async () => store.token,
    putCachedToken: async (t) => {
      store.token = t;
    },
    clearCachedToken: async () => {
      store.token = null;
    },
    sleep: async () => {},
  };
}

const accounts = (...rows: [string, number][]) => ({
  body: { result: rows.map(([accountNo, accountSeq]) => ({ accountNo, accountSeq, accountType: "BROKERAGE" })) },
});
const bp = (currency: "KRW" | "USD", amount: string) => ({ body: { result: { currency, cashBuyingPower: amount } } });

describe("fetchTossSync", () => {
  it("캐시된 토큰과 계좌 헤더로 계좌마다 보유 종목·원화·달러 예수금을 받고, 환율로 원화 환산한다", async () => {
    const { fetchFn, calls } = fakeToss({
      "/api/v1/accounts": [accounts(["12345678901", 1], ["55555551234", 2])],
      "/api/v1/holdings": [{ body: holdingsBody([samsung]) }, { body: holdingsBody([apple]) }],
      "/api/v1/buying-power": [bp("KRW", "1000"), bp("USD", "0"), bp("KRW", "0"), bp("USD", "10")],
      "/api/v1/exchange-rate": [{ body: { result: { baseCurrency: "USD", quoteCurrency: "KRW", midRate: "1400" } } }],
    });
    const r = await fetchTossSync(deps(fetchFn as unknown as typeof fetch));
    expect(calls.some((c) => c.path === "/oauth2/token")).toBe(false);
    expect(calls.every((c) => c.method === "GET" && c.headers.authorization === "Bearer cached-token")).toBe(true);
    expect(calls.filter((c) => c.path === "/api/v1/holdings").map((c) => c.headers["x-tossinvest-account"])).toEqual(["1", "2"]);
    expect(calls.filter((c) => c.path === "/api/v1/buying-power").map((c) => c.query)).toEqual([
      "?currency=KRW",
      "?currency=USD",
      "?currency=KRW",
      "?currency=USD",
    ]);
    expect(calls.find((c) => c.path === "/api/v1/accounts")!.headers["x-tossinvest-account"]).toBeUndefined();
    expect(r).toEqual({
      warnings: [],
      accounts: [
        {
          account: "8901",
          cash: 1000,
          holdings: [{ market: "KR", symbol: "005930", name: "삼성전자", quantity: 100, average_buy_price: 65000 }],
        },
        {
          account: "1234",
          cash: 14_000,
          holdings: [{ market: "US", symbol: "AAPL", name: "Apple Inc.", quantity: 0.5, average_buy_price: 155.3 }],
        },
      ],
    });
  });

  it("보유 종목은 페이지 없이 계좌당 한 번만 부른다 (공식 스펙에 페이지 파라미터가 없다)", async () => {
    const many = Array.from({ length: 150 }, (_, i) => ({ ...samsung, symbol: String(100000 + i) }));
    const { fetchFn, calls } = fakeToss({
      "/api/v1/accounts": [accounts(["12345678901", 7])],
      "/api/v1/holdings": [{ body: holdingsBody(many) }],
      "/api/v1/buying-power": [bp("KRW", "0"), bp("USD", "0")],
    });
    const r = await fetchTossSync(deps(fetchFn as unknown as typeof fetch));
    expect(calls.filter((c) => c.path === "/api/v1/holdings")).toHaveLength(1);
    expect(calls.some((c) => c.path === "/api/v1/exchange-rate")).toBe(false); // 달러가 없으면 환율도 안 부른다
    expect(r.accounts[0]!.holdings).toHaveLength(150);
  });

  it("캐시가 없으면 form 형식으로 토큰을 받아 캐시한다", async () => {
    const { fetchFn, calls } = fakeToss({
      "/oauth2/token": [{ body: { access_token: "new-token", token_type: "Bearer", expires_in: 86400 } }],
      "/api/v1/accounts": [{ body: { result: [] } }],
    });
    const d = deps(fetchFn as unknown as typeof fetch, null);
    await fetchTossSync(d);
    const token = calls.find((c) => c.path === "/oauth2/token")!;
    expect(token.method).toBe("POST");
    expect(token.headers["content-type"]).toBe("application/x-www-form-urlencoded");
    expect(Object.fromEntries(new URLSearchParams(token.body))).toEqual({
      grant_type: "client_credentials",
      client_id: "id",
      client_secret: "secret",
    });
    expect(d.store.token).toBe("new-token");
  });

  it("401이면 토큰을 한 번만 다시 받는다", async () => {
    const { fetchFn, calls } = fakeToss({
      "/api/v1/accounts": [{ status: 401, body: { error: { code: "token-revoked" } } }, { body: { result: [] } }],
      "/oauth2/token": [{ body: { access_token: "new-token", expires_in: 86400 } }],
    });
    const d = deps(fetchFn as unknown as typeof fetch);
    expect(await fetchTossSync(d)).toEqual({ accounts: [], warnings: [] });
    expect(calls.filter((c) => c.path === "/oauth2/token")).toHaveLength(1);
    expect(d.store.token).toBe("new-token");
  });

  it("다시 받은 토큰도 401이면 auth_failed (무한 재발급하지 않는다)", async () => {
    const { fetchFn, calls } = fakeToss({
      "/api/v1/accounts": [{ status: 401 }, { status: 401 }],
      "/oauth2/token": [{ body: { access_token: "new-token", expires_in: 86400 } }],
    });
    await expect(fetchTossSync(deps(fetchFn as unknown as typeof fetch))).rejects.toMatchObject({ code: "auth_failed" });
    expect(calls.filter((c) => c.path === "/oauth2/token")).toHaveLength(1);
  });

  it("429는 재시도하지 않고 rate_limited", async () => {
    const { fetchFn, calls } = fakeToss({ "/api/v1/accounts": [{ status: 429, body: { error: { code: "rate-limit-exceeded" } } }] });
    await expect(fetchTossSync(deps(fetchFn as unknown as typeof fetch))).rejects.toMatchObject({ code: "rate_limited" });
    expect(calls).toHaveLength(1);
  });

  it("허용 IP가 아니면 ip_not_allowed (조회·토큰 발급 모두)", async () => {
    const a = fakeToss({ "/api/v1/accounts": [{ status: 403, body: { error: { code: "ip-not-allowed" } } }] });
    await expect(fetchTossSync(deps(a.fetchFn as unknown as typeof fetch))).rejects.toMatchObject({ code: "ip_not_allowed" });
    const b = fakeToss({ "/oauth2/token": [{ status: 403, body: { error: "access_denied" } }] });
    await expect(fetchTossSync(deps(b.fetchFn as unknown as typeof fetch, null))).rejects.toMatchObject({ code: "ip_not_allowed" });
  });

  it("토큰 발급 실패는 auth_failed", async () => {
    const { fetchFn } = fakeToss({ "/oauth2/token": [{ status: 401, body: { error: "invalid_client" } }] });
    await expect(fetchTossSync(deps(fetchFn as unknown as typeof fetch, null))).rejects.toMatchObject({ code: "auth_failed" });
  });

  it("보유 종목 응답이 불완전하면 incomplete로 멈춘다 (기존 값을 지우지 않게)", async () => {
    const { fetchFn } = fakeToss({
      "/api/v1/accounts": [accounts(["12345678901", 1])],
      "/api/v1/holdings": [{ body: { result: { totalPurchaseAmount: { krw: "0" } } } }],
    });
    await expect(fetchTossSync(deps(fetchFn as unknown as typeof fetch))).rejects.toMatchObject({ code: "incomplete" });
  });

  it("5xx는 upstream_error", async () => {
    const { fetchFn } = fakeToss({
      "/api/v1/accounts": [accounts(["12345678901", 1])],
      "/api/v1/holdings": [{ status: 500, body: { error: { code: "maintenance" } } }],
    });
    await expect(fetchTossSync(deps(fetchFn as unknown as typeof fetch))).rejects.toMatchObject({ code: "upstream_error" });
  });

  it("환율만 못 받으면 달러 예수금을 빼고 알린다", async () => {
    const { fetchFn } = fakeToss({
      "/api/v1/accounts": [accounts(["12345678901", 1])],
      "/api/v1/holdings": [{ body: holdingsBody([]) }],
      "/api/v1/buying-power": [bp("KRW", "500"), bp("USD", "3.5")],
      "/api/v1/exchange-rate": [{ status: 404, body: { error: { code: "exchange-rate-not-found" } } }],
    });
    expect(await fetchTossSync(deps(fetchFn as unknown as typeof fetch))).toEqual({
      accounts: [{ account: "8901", cash: 500, holdings: [] }],
      warnings: ["usd_cash_omitted"],
    });
  });
});
