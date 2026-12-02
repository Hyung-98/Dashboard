import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  NH_ALLOWED_PATHS,
  NH_BASE_URL,
  buildNhResult,
  fetchNhSync,
  hasNextPage,
  normalizeKrSymbol,
  parseNhAccounts,
  parseNhKrBalance,
  parseNhUsBalance,
  type NhDeps,
} from "./nh";
import { SyncError, accountLabels, mergeHoldings } from "./types";

describe("나무 응답 매핑", () => {
  it("운영 계좌(01·02)만 고른다", () => {
    expect(
      parseNhAccounts({
        Output_0: [
          { acct_no: "12345678901", acct_type: "01" },
          { acct_no: "99999999999", acct_type: "03" },
          { acct_no: "22222222222", acct_type: "02" },
        ],
      })
    ).toEqual(["12345678901", "22222222222"]);
    expect(() => parseNhAccounts({})).toThrow(SyncError);
  });

  it("국내 잔고: 문자열 숫자·A 접두어·수량 0 처리", () => {
    expect(normalizeKrSymbol("A005930")).toBe("005930");
    const r = parseNhKrBalance({ dca: "1,250,000" }, [
      { iem_cd: "A005930", iem_nm: "삼성전자", itg_bnc_qty: "10", phs_pr: "70000" },
      { iem_cd: "000660", iem_nm: "SK하이닉스", itg_bnc_qty: 0, phs_pr: 100000 },
    ]);
    expect(r).toEqual({
      cash: 1_250_000,
      holdings: [{ market: "KR", symbol: "005930", name: "삼성전자", quantity: 10, average_buy_price: 70000 }],
    });
  });

  it("숫자가 아닌 값이 오면 반영하지 않는다", () => {
    expect(() => parseNhKrBalance({}, [])).toThrow(SyncError);
    expect(() => parseNhKrBalance({ dca: 0 }, [{ iem_cd: "005930", itg_bnc_qty: "x", phs_pr: 1 }])).toThrow(SyncError);
  });

  it("해외 잔고: 미국만, 달러 평균 단가, 환율", () => {
    const r = parseNhUsBalance({ fc_dca: 12.5 }, [
      { fc_sec_trd_nat_cd: "200", iem_cd: "aapl", iem_nm: "애플", cns_bse_bnc_qty: 3, fc_avg_phs_pr: 190.25, tdt_sby_bse_xcg_rt: 1400 },
      { fc_sec_trd_nat_cd: "070", iem_cd: "7203", iem_nm: "도요타", cns_bse_bnc_qty: 1, fc_avg_phs_pr: 2000 },
    ]);
    expect(r).toEqual({
      usdCash: 12.5,
      usdKrw: 1400,
      holdings: [{ market: "US", symbol: "AAPL", name: "애플", quantity: 3, average_buy_price: 190.25 }],
    });
  });

  it("계좌 라벨은 뒤 4자리, 겹치면 더 길게", () => {
    expect(accountLabels(["12345678901", "99999998901"])).toEqual(["78901", "98901"]);
    expect(accountLabels(["123-45-6789"])).toEqual(["6789"]);
  });

  it("같은 종목은 합치고 평균 단가를 가중 평균한다", () => {
    expect(
      mergeHoldings([
        { market: "KR", symbol: "005930", name: "a", quantity: 1, average_buy_price: 100 },
        { market: "KR", symbol: "005930", name: "a", quantity: 3, average_buy_price: 200 },
      ])
    ).toEqual([{ market: "KR", symbol: "005930", name: "a", quantity: 4, average_buy_price: 175 }]);
  });

  it("달러 예수금은 환율이 있으면 원화로 더하고, 없으면 빼고 알린다", () => {
    const withRate = buildNhResult([
      { accountNo: "1111", kr: { cash: 1000, holdings: [] }, us: { holdings: [], usdCash: 10, usdKrw: 1400 } },
    ]);
    expect(withRate.accounts[0]!.cash).toBe(15_000);
    expect(withRate.warnings).toEqual([]);
    const noRate = buildNhResult([
      { accountNo: "1111", kr: { cash: 1000, holdings: [] }, us: { holdings: [], usdCash: 10, usdKrw: null } },
    ]);
    expect(noRate.accounts[0]!.cash).toBe(1000);
    expect(noRate.warnings).toEqual(["usd_cash_omitted"]);
  });
});

describe("hasNextPage (NH 종료 판정 규칙)", () => {
  it("규칙표대로", () => {
    expect(hasNextPage(null, "Y", undefined, undefined)).toBe(false);
    expect(hasNextPage("a", "N", "00165", undefined)).toBe(false);
    expect(hasNextPage("a", "Y", undefined, undefined)).toBe(true);
    expect(hasNextPage("a", null, "00218", undefined)).toBe(true);
    expect(hasNextPage("a", null, "00000", undefined)).toBe(false);
    expect(hasNextPage("a", "Y", undefined, "a")).toBe(false); // 직전과 같으면 무한루프 방지
  });
});

describe("조회 전용", () => {
  it("허용 경로에 주문 경로가 없다", () => {
    expect(NH_ALLOWED_PATHS.every((p) => !/order|ord/i.test(p))).toBe(true);
    const src = readFileSync(resolve(process.cwd(), "supabase/functions/broker-sync/nh.ts"), "utf8");
    expect(src).not.toMatch(/\/order/i);
  });
});

/** 가짜 NH 서버: 경로별 응답을 차례로 돌려준다 */
function fakeNh(routes: Record<string, Array<{ status?: number; body?: unknown; headers?: Record<string, string> }>>) {
  const calls: { path: string; headers: Record<string, string>; body?: unknown }[] = [];
  const fetchFn = vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    expect(url.origin).toBe(new URL(NH_BASE_URL).origin);
    const path = url.pathname;
    calls.push({
      path,
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    const queue = routes[path];
    const next = queue?.shift();
    if (!next) throw new Error(`unexpected call ${path}`);
    return new Response(JSON.stringify(next.body ?? {}), { status: next.status ?? 200, headers: next.headers });
  });
  return { fetchFn, calls };
}

function deps(fetchFn: typeof fetch, cached: string | null = "cached-token"): NhDeps & { store: { token: string | null } } {
  const store = { token: cached };
  return {
    store,
    fetch: fetchFn,
    appKey: "k",
    appSecret: "s",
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

const balanceKr = (holdings: unknown[], headers?: Record<string, string>) => ({
  body: { Output_0: { dca: 100 }, Output_1: holdings },
  headers,
});
const balanceUs = { body: { Output_0: { fc_dca: 0 }, Output_1: [] } };

describe("fetchNhSync", () => {
  it("캐시된 토큰을 쓰고, 연속조회로 모든 페이지를 모은다", async () => {
    const { fetchFn, calls } = fakeNh({
      "/n2/acctinfo": [{ body: { Output_0: [{ acct_no: "12345678901", acct_type: "01" }] } }],
      "/krstock/inquiry/v1/balance": [
        balanceKr([{ iem_cd: "005930", iem_nm: "삼성전자", itg_bnc_qty: 1, phs_pr: 1 }], { cts: "p2", cts_flag: "Y" }),
        balanceKr([{ iem_cd: "000660", iem_nm: "하이닉스", itg_bnc_qty: 2, phs_pr: 2 }], { cts_flag: "N" }),
      ],
      "/gbstock/inquiry/v1/balance": [balanceUs],
    });
    const d = deps(fetchFn as unknown as typeof fetch);
    const r = await fetchNhSync(d);
    expect(calls.some((c) => c.path === "/oauth2/token")).toBe(false);
    expect(calls.every((c) => c.path === "/oauth2/token" || c.headers.authorization === "Bearer cached-token")).toBe(true);
    expect(calls[2]!.headers.cts).toBe("p2");
    expect(r.accounts).toEqual([
      {
        account: "8901",
        cash: 100,
        holdings: [
          { market: "KR", symbol: "005930", name: "삼성전자", quantity: 1, average_buy_price: 1 },
          { market: "KR", symbol: "000660", name: "하이닉스", quantity: 2, average_buy_price: 2 },
        ],
      },
    ]);
  });

  it("401이면 토큰을 한 번만 다시 받는다", async () => {
    const { fetchFn, calls } = fakeNh({
      "/n2/acctinfo": [{ status: 401 }, { body: { Output_0: [] } }],
      "/oauth2/token": [{ body: { access_token: "new-token", expires_in: 86400 } }],
    });
    const d = deps(fetchFn as unknown as typeof fetch);
    const r = await fetchNhSync(d);
    expect(r.accounts).toEqual([]);
    expect(calls.filter((c) => c.path === "/oauth2/token")).toHaveLength(1);
    expect(d.store.token).toBe("new-token");
  });

  it("429는 재시도하지 않고 rate_limited", async () => {
    const { fetchFn } = fakeNh({ "/n2/acctinfo": [{ status: 429 }] });
    await expect(fetchNhSync(deps(fetchFn as unknown as typeof fetch))).rejects.toMatchObject({ code: "rate_limited" });
  });

  it("잔고 요약이 없으면 incomplete로 멈춘다 (기존 값을 지우지 않게)", async () => {
    const { fetchFn } = fakeNh({
      "/n2/acctinfo": [{ body: { Output_0: [{ acct_no: "12345678901", acct_type: "01" }] } }],
      "/krstock/inquiry/v1/balance": [{ body: { rsp_cd: "x", rsp_msg: "error" } }],
    });
    await expect(fetchNhSync(deps(fetchFn as unknown as typeof fetch))).rejects.toMatchObject({ code: "incomplete" });
  });

  it("HTTP 200이어도 보유 종목 목록(Output_1)이 없으면 incomplete (업무 실패로 기존 값을 지우지 않게)", async () => {
    const { fetchFn } = fakeNh({
      "/n2/acctinfo": [{ body: { Output_0: [{ acct_no: "12345678901", acct_type: "01" }] } }],
      "/krstock/inquiry/v1/balance": [{ body: { Output_0: { dca: 0 }, rsp_cd: "x", rsp_msg: "조회 실패" } }],
    });
    await expect(fetchNhSync(deps(fetchFn as unknown as typeof fetch))).rejects.toMatchObject({ code: "incomplete" });
  });

  it("cts_flag 없이 응답코드로만 알리는 연속조회도 끝까지 모은다", async () => {
    const { fetchFn, calls } = fakeNh({
      "/n2/acctinfo": [{ body: { Output_0: [{ acct_no: "12345678901", acct_type: "01" }] } }],
      "/krstock/inquiry/v1/balance": [
        { body: { Output_0: { dca: 1 }, Output_1: [{ iem_cd: "005930", itg_bnc_qty: 1, phs_pr: 1 }], rsp_cd: "00165" }, headers: { cts: "k2" } },
        { body: { Output_0: { dca: 1 }, Output_1: [{ iem_cd: "000660", itg_bnc_qty: 1, phs_pr: 1 }], rsp_cd: "00000" }, headers: { cts: "k3" } },
      ],
      "/gbstock/inquiry/v1/balance": [balanceUs],
    });
    const r = await fetchNhSync(deps(fetchFn as unknown as typeof fetch));
    expect(r.accounts[0]!.holdings.map((h) => h.symbol)).toEqual(["005930", "000660"]);
    expect(calls.filter((c) => c.path === "/krstock/inquiry/v1/balance")[1]!.headers.cts).toBe("k2");
  });

  it("토큰 발급 실패는 auth_failed", async () => {
    const { fetchFn } = fakeNh({ "/oauth2/token": [{ status: 400, body: { error: "invalid" } }] });
    await expect(fetchNhSync(deps(fetchFn as unknown as typeof fetch, null))).rejects.toMatchObject({ code: "auth_failed" });
  });
});
