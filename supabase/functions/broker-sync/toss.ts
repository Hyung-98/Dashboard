/**
 * 토스증권 Open API — 조회 전용 어댑터.
 * 스펙: 토스증권 공식 OpenAPI 문서 v1.2.32 (openapi.tossinvest.com/openapi-docs/latest/openapi.json, overview.md, faq.md)
 *
 * 🔒 호출할 수 있는 경로는 TOSS_ALLOWED_PATHS뿐이다. 주문을 만들거나 바꾸는 경로는 이 파일에 없다.
 * 🔒 토큰은 클라이언트당 1개만 유효하고 새로 발급하면 이전 토큰이 즉시 무효가 된다.
 *    그래서 만료 전까지 캐시를 재사용하고 401일 때만 다시 발급한다.
 * 🔒 응답 원문·토큰·계좌번호는 로그로 남기지 않는다(오류는 SyncError 코드로만).
 */
import { SyncError, accountLabels, mergeHoldings, toNumber, type SyncAccount, type SyncHolding, type SyncResult } from "./types.ts";

export const TOSS_BASE_URL = "https://openapi.tossinvest.com";

export const TOSS_ALLOWED_PATHS = [
  "/oauth2/token",
  "/api/v1/accounts",
  "/api/v1/holdings",
  "/api/v1/buying-power",
  "/api/v1/exchange-rate",
] as const;
export type TossPath = (typeof TOSS_ALLOWED_PATHS)[number];

/**
 * 호출 사이 간격. 그룹별 초당 한도 중 가장 낮은 것이 ORDER_INFO(매수 가능 금액)의
 * 09:00~09:10 피크 한도 초당 3회라 그보다 넉넉하게 띄운다. ACCOUNT(초당 1회)는 한 번만 부른다.
 */
const CALL_INTERVAL_MS = 400;

type Json = Record<string, unknown>;

function isObject(v: unknown): v is Json {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** 성공 응답은 { result: ... } 모양이다. 없으면 반영하지 않는다. */
function resultOf(body: unknown): unknown {
  if (!isObject(body) || !("result" in body)) throw new SyncError("incomplete");
  return body.result;
}

// ---------------------------------------------------------------- 응답 매핑 (순수 함수)

export interface TossAccount {
  /** X-Tossinvest-Account 헤더에 넣는 계좌 식별 키 */
  seq: string;
  /** 계좌번호 원문 — 라벨(뒤 4자리)을 만드는 데만 쓰고 저장·로그하지 않는다 */
  accountNo: string;
}

/** GET /api/v1/accounts → 종합매매(BROKERAGE) 계좌 목록 */
export function parseTossAccounts(body: unknown): TossAccount[] {
  const rows = resultOf(body);
  if (!Array.isArray(rows)) throw new SyncError("incomplete");
  const out: TossAccount[] = [];
  for (const r of rows) {
    if (!isObject(r)) throw new SyncError("incomplete");
    const seq = toNumber(r.accountSeq);
    const accountNo = typeof r.accountNo === "string" ? r.accountNo.trim() : "";
    if (!Number.isInteger(seq) || !accountNo) throw new SyncError("incomplete");
    // 문서상 지금은 BROKERAGE만 오지만, 다른 유형(연금 등)이 생겨도 보유 종목 형식이 같다는 보장이 없어 고르지 않는다
    if (r.accountType !== "BROKERAGE") continue;
    if (!out.some((a) => a.seq === String(seq))) out.push({ seq: String(seq), accountNo });
  }
  return out;
}

/** 국내는 원, 미국은 달러여야 한다. 통화가 시장과 다르면 단위를 믿을 수 없다. */
const MARKET_CURRENCY = { KR: "KRW", US: "USD" } as const;

/**
 * GET /api/v1/holdings → 보유 종목.
 * 평균 매입가(averagePurchasePrice)는 거래 통화 기준이라 미국 종목은 달러다 (우리 저장 규칙과 같다).
 * 국내·미국 외 시장(문서상 enum에 없음)은 담을 곳이 없어 건너뛰고 알린다.
 */
export function parseTossHoldings(body: unknown): { holdings: SyncHolding[]; skippedOtherMarket: boolean } {
  const result = resultOf(body);
  if (!isObject(result) || !Array.isArray(result.items)) throw new SyncError("incomplete");
  const holdings: SyncHolding[] = [];
  let skippedOtherMarket = false;
  for (const r of result.items) {
    if (!isObject(r)) throw new SyncError("incomplete");
    const market = r.marketCountry;
    if (market !== "KR" && market !== "US") {
      skippedOtherMarket = true;
      continue;
    }
    if (r.currency !== MARKET_CURRENCY[market]) throw new SyncError("incomplete");
    const raw = typeof r.symbol === "string" ? r.symbol.trim() : "";
    const symbol = market === "US" ? raw.toUpperCase() : raw;
    const quantity = toNumber(r.quantity);
    const avg = toNumber(r.averagePurchasePrice);
    if (!symbol || !Number.isFinite(quantity) || !Number.isFinite(avg)) throw new SyncError("incomplete");
    if (quantity <= 0) continue;
    const name = typeof r.name === "string" ? r.name.trim() : "";
    holdings.push({ market, symbol, name: name || null, quantity, average_buy_price: avg });
  }
  return { holdings, skippedOtherMarket };
}

/**
 * GET /api/v1/buying-power?currency=KRW|USD → 현금 기반 매수 가능 금액(미수 미발생 기준).
 * 토스 Open API에는 '예수금' 엔드포인트가 따로 없어 이 값을 예수금으로 쓴다.
 */
export function parseTossBuyingPower(body: unknown, currency: "KRW" | "USD"): number {
  const result = resultOf(body);
  if (!isObject(result) || result.currency !== currency) throw new SyncError("incomplete");
  const amount = toNumber(result.cashBuyingPower);
  if (!Number.isFinite(amount)) throw new SyncError("incomplete");
  return amount;
}

/** GET /api/v1/exchange-rate?baseCurrency=USD&quoteCurrency=KRW → 매매기준율(midRate). 못 쓰면 null */
export function parseTossUsdKrw(body: unknown): number | null {
  try {
    const result = resultOf(body);
    if (!isObject(result) || result.baseCurrency !== "USD" || result.quoteCurrency !== "KRW") return null;
    const rate = toNumber(result.midRate);
    return Number.isFinite(rate) && rate > 0 ? rate : null;
  } catch {
    return null;
  }
}

export interface TossAccountRaw {
  accountNo: string;
  holdings: SyncHolding[];
  krwCash: number;
  usdCash: number;
}

/** 계좌별 결과를 broker_apply_sync 형식으로 묶는다 */
export function buildTossResult(accounts: TossAccountRaw[], usdKrw: number | null, skippedOtherMarket = false): SyncResult {
  const labels = accountLabels(accounts.map((a) => a.accountNo));
  const warnings = new Set<string>();
  if (skippedOtherMarket) warnings.add("other_market_skipped");
  const out: SyncAccount[] = accounts.map((a, i) => {
    let cash = a.krwCash;
    if (a.usdCash > 0) {
      if (usdKrw) cash += Math.round(a.usdCash * usdKrw);
      else warnings.add("usd_cash_omitted"); // 환율을 모르면 달러 예수금은 빼고 알린다
    }
    return { account: labels[i]!, cash, holdings: mergeHoldings(a.holdings) };
  });
  return { accounts: out, warnings: [...warnings] };
}

// ---------------------------------------------------------------- 호출

export interface TossDeps {
  fetch: typeof fetch;
  clientId: string;
  clientSecret: string;
  /** 캐시된 토큰 (없으면 null) */
  getCachedToken: () => Promise<string | null>;
  putCachedToken: (token: string, expiresAt: Date) => Promise<void>;
  clearCachedToken: () => Promise<void>;
  sleep?: (ms: number) => Promise<void>;
}

function assertAllowed(path: string): asserts path is TossPath {
  if (!(TOSS_ALLOWED_PATHS as readonly string[]).includes(path)) {
    throw new Error(`toss path not allowed: ${path}`);
  }
}

/** 오류 응답 { error: { code } }에서 코드만 꺼낸다 (메시지·requestId는 쓰지 않는다) */
async function errorCode(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as unknown;
    if (isObject(body)) {
      if (isObject(body.error) && typeof body.error.code === "string") return body.error.code;
      if (typeof body.error === "string") return body.error; // 토큰 발급은 OAuth2 형식 { error: "access_denied" }
    }
  } catch {
    // 본문이 JSON이 아니면 코드 없음
  }
  return "";
}

/** 허용 IP 목록에 없는 곳에서 부르면 403 (토큰 발급은 access_denied, 그 밖은 ip-not-allowed) */
function isIpBlocked(code: string): boolean {
  return code === "ip-not-allowed" || code === "access_denied";
}

async function issueToken(deps: TossDeps): Promise<string> {
  const path = "/oauth2/token";
  assertAllowed(path);
  const res = await deps.fetch(`${TOSS_BASE_URL}${path}`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: deps.clientId,
      client_secret: deps.clientSecret,
    }).toString(),
    signal: AbortSignal.timeout(10_000),
  });
  if (res.status === 429) throw new SyncError("rate_limited");
  if (res.status === 403 && isIpBlocked(await errorCode(res))) throw new SyncError("ip_not_allowed");
  if (!res.ok) throw new SyncError("auth_failed");
  const body = (await res.json()) as unknown;
  const token = isObject(body) && typeof body.access_token === "string" ? body.access_token : "";
  if (!token) throw new SyncError("auth_failed");
  const expiresIn = isObject(body) ? toNumber(body.expires_in) : NaN;
  const expiresAt = new Date(Date.now() + (Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 86_400) * 1000);
  await deps.putCachedToken(token, expiresAt);
  return token;
}

async function getToken(deps: TossDeps, force: boolean): Promise<string> {
  if (!force) {
    const cached = await deps.getCachedToken();
    if (cached) return cached;
  }
  return issueToken(deps);
}

/**
 * GET 조회. 401이면 토큰을 한 번만 다시 받는다. 429는 재시도하지 않는다.
 * 호출 사이를 띄워 그룹별 초당 한도를 넘지 않게 한다.
 */
async function get(deps: TossDeps, path: TossPath, opts: { account?: string; query?: Record<string, string> } = {}): Promise<unknown> {
  assertAllowed(path);
  const sleep = deps.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const url = new URL(`${TOSS_BASE_URL}${path}`);
  for (const [k, v] of Object.entries(opts.query ?? {})) url.searchParams.set(k, v);
  let force = false;
  for (let attempt = 0; attempt < 2; attempt++) {
    const headers: Record<string, string> = { authorization: `Bearer ${await getToken(deps, force)}` };
    if (opts.account !== undefined) headers["x-tossinvest-account"] = opts.account;
    await sleep(CALL_INTERVAL_MS);
    const res = await deps.fetch(url, { method: "GET", headers, signal: AbortSignal.timeout(15_000) });
    if (res.status === 401 && attempt === 0) {
      await deps.clearCachedToken();
      force = true;
      continue;
    }
    if (res.status === 401) throw new SyncError("auth_failed");
    if (res.status === 403) throw new SyncError(isIpBlocked(await errorCode(res)) ? "ip_not_allowed" : "auth_failed");
    if (res.status === 429) throw new SyncError("rate_limited");
    if (!res.ok) throw new SyncError("upstream_error");
    try {
      return (await res.json()) as unknown;
    } catch {
      throw new SyncError("incomplete");
    }
  }
  throw new SyncError("auth_failed");
}

/**
 * 토스 계좌 전체의 보유 종목·예수금을 가져온다 (조회만).
 * 보유 종목·매수 가능 금액 API는 페이지 없이 한 번에 전부 준다(공식 스펙에 페이지 파라미터가 없다).
 */
export async function fetchTossSync(deps: TossDeps): Promise<SyncResult> {
  const accounts = parseTossAccounts(await get(deps, "/api/v1/accounts"));
  const raws: TossAccountRaw[] = [];
  let skippedOtherMarket = false;
  for (const a of accounts) {
    const h = parseTossHoldings(await get(deps, "/api/v1/holdings", { account: a.seq }));
    skippedOtherMarket ||= h.skippedOtherMarket;
    const krwCash = parseTossBuyingPower(
      await get(deps, "/api/v1/buying-power", { account: a.seq, query: { currency: "KRW" } }),
      "KRW"
    );
    const usdCash = parseTossBuyingPower(
      await get(deps, "/api/v1/buying-power", { account: a.seq, query: { currency: "USD" } }),
      "USD"
    );
    raws.push({ accountNo: a.accountNo, holdings: h.holdings, krwCash, usdCash });
  }

  let usdKrw: number | null = null;
  if (raws.some((r) => r.usdCash > 0)) {
    try {
      usdKrw = parseTossUsdKrw(
        await get(deps, "/api/v1/exchange-rate", { query: { baseCurrency: "USD", quoteCurrency: "KRW" } })
      );
    } catch (e) {
      // 환율만 못 받은 경우는 달러 예수금을 빼고 알린다. 인증·한도 문제는 그대로 실패로 본다.
      if (e instanceof SyncError && (e.code === "auth_failed" || e.code === "rate_limited" || e.code === "ip_not_allowed")) throw e;
      usdKrw = null;
    }
  }
  return buildTossResult(raws, usdKrw, skippedOtherMarket);
}
