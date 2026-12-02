/// <reference path="../deno.d.ts" />
/** Ambient Deno types for IDE; runtime provides real global in Supabase Edge Functions. */
declare const Deno: {
  serve: (handler: (req: Request) => Promise<Response> | Response) => void;
  env: { get: (key: string) => string | undefined };
};

import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "../_shared/cors.ts";

const KIS_REAL_BASE = "https://openapi.koreainvestment.com:9443";
const KIS_DEMO_BASE = "https://openapivts.koreainvestment.com:29443";
// Domestic stock TR IDs
const TR_ID_REAL_DOMESTIC = "FHKST01010100";
const TR_ID_DEMO_DOMESTIC = "VHKST01010100";
// Overseas stock endpoints / TR IDs
// 실전: 현재가상세(price-detail)는 현재가(last)와 당일환율(t_rate)을 함께 돌려주므로 원화 환산이 가능하다.
// 모의: 현재가상세를 지원하지 않으므로 현재체결가(price)만 조회한다 (환율 없음 → krwPrice null).
const OVERSEAS_PRICE_PATH = "/uapi/overseas-price/v1/quotations/price";
const OVERSEAS_PRICE_DETAIL_PATH = "/uapi/overseas-price/v1/quotations/price-detail";
const TR_ID_REAL_OVERSEAS_DETAIL = "HHDFS76200200";
const TR_ID_DEMO_OVERSEAS = "HHDFSCNT0200";

type QuoteCurrency = "KRW" | "USD";

/** 종목별 시세. price는 해당 시장 통화 기준, krwPrice는 원화 환산가 (환산 불가 시 null). */
interface Quote {
  price: number | null;
  currency: QuoteCurrency;
  krwPrice: number | null;
  exchangeRate?: number;
}

/**
 * KIS expects 6-character 종목코드.
 * Codes like "0072R0" (ETF/ETN with letter classification) are valid and sent as-is.
 * For pure numeric codes, pad with leading zeros to 6 digits.
 */
function toSixDigitSymbol(s: string): string {
  const code = s.trim().toUpperCase();

  // Already 6 characters (may include letters like "0072R0") — use as-is
  if (code.length === 6) return code;

  // Extract digits and pad to 6
  const digits = code.replace(/\D/g, "");
  if (digits.length >= 6) return digits.slice(0, 6);
  return digits.padStart(6, "0");
}

/** Get exchange code for US stocks. Defaults to NAS (Nasdaq). */
function getExchangeCode(exchange?: string): string {
  if (!exchange) return "NAS";
  const normalized = exchange.toUpperCase();
  if (normalized === "NYS" || normalized === "NYSE") return "NYS";
  if (normalized === "AMS" || normalized === "AMEX") return "AMS";
  return "NAS";
}

/** In-memory token cache by env (real/demo), reused within same isolate. */
const tokenCache: { real?: { token: string; expiresAt: number }; demo?: { token: string; expiresAt: number } } = {};
/** Serialize token fetch: only one in-flight request per real/demo so we don't hit KIS "1 token per minute" limit. */
const tokenFetchPromise: { real?: Promise<string>; demo?: Promise<string> } = {};
const EXPIRY_BUFFER_MS = 60 * 1000;
const DB_POLL_MS = 2000;
const DB_POLL_ATTEMPTS = 5;

interface ReqBody {
  symbol?: string;
  /** Batch: multiple symbols in one request; one token, then one price call per symbol. */
  symbols?: string[];
  demo?: boolean;
  /** Market for single symbol request. */
  market?: "KR" | "US";
  /** Batch with market info: multiple symbols with their markets. */
  items?: Array<{ symbol: string; market: "KR" | "US"; exchange?: string }>;
}

interface TokenResponse {
  access_token?: string;
  access_token_token_expired?: string;
}

interface KISPriceOutput {
  stck_prpr?: string;
  rt_cd?: string;
  msg_cd?: string;
  msg1?: string;
}

interface KISPriceResponse {
  rt_cd?: string;
  output?: KISPriceOutput;
}

/** kis_token_cache row (table not in generated client types). */
interface KisTokenCacheRow {
  token: string;
  expires_at: string;
}

function jsonResponse(data: unknown, status: number, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", ...headers },
  });
}

function getSupabase() {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY not set");
  return createClient(url, key);
}

/** Fetch new token from KIS and return { token, expiresAt }. */
async function fetchTokenFromKIS(
  base: string,
  appKey: string,
  appSecret: string
): Promise<{ token: string; expiresAt: number }> {
  const tokenRes = await fetch(`${base}/oauth2/tokenP`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      grant_type: "client_credentials",
      appkey: appKey,
      appsecret: appSecret,
    }),
  });
  if (!tokenRes.ok) {
    const text = await tokenRes.text();
    throw new Error(`KIS token failed: ${tokenRes.status} ${text}`);
  }
  const tokenData = (await tokenRes.json()) as TokenResponse;
  const tok = tokenData.access_token;
  if (!tok) throw new Error("KIS token response missing access_token");
  const expiredStr = tokenData.access_token_token_expired;
  const expiresAt = expiredStr
    ? new Date(expiredStr.replace(" ", "T")).getTime() - EXPIRY_BUFFER_MS
    : Date.now() + 23 * 60 * 60 * 1000;
  return { token: tok, expiresAt };
}

/** Invalidate cached token so next getAccessToken fetches a fresh one. */
function invalidateToken(demo: boolean) {
  const cacheKey = demo ? "demo" : "real";
  delete tokenCache[cacheKey];
  delete tokenFetchPromise[cacheKey];
}

/** Force-refresh: bypass cache, fetch new token from KIS, update DB. */
async function forceRefreshToken(base: string, appKey: string, appSecret: string, demo: boolean): Promise<string> {
  const cacheKey = demo ? "demo" : "real";
  invalidateToken(demo);
  const { token, expiresAt } = await fetchTokenFromKIS(base, appKey, appSecret);
  tokenCache[cacheKey] = { token, expiresAt };
  try {
    const db = getSupabase() as {
      from: (table: string) => {
        upsert: (row: Record<string, unknown>, opts: { onConflict: string }) => Promise<unknown>;
      };
    };
    await db.from("kis_token_cache").upsert(
      { env: cacheKey, token, expires_at: new Date(expiresAt).toISOString(), refresh_started_at: null },
      { onConflict: "env" },
    );
  } catch {
    // DB update failure is non-fatal
  }
  return token;
}

/** Get access token: in-memory cache, then DB cache (shared across isolates), then KIS with soft lock. */
async function getAccessToken(base: string, appKey: string, appSecret: string, demo: boolean): Promise<string> {
  const now = Date.now();
  const cacheKey = demo ? "demo" : "real";
  const entry = tokenCache[cacheKey];
  if (entry && entry.expiresAt > now + EXPIRY_BUFFER_MS) {
    return entry.token;
  }

  let tokenPromise = tokenFetchPromise[cacheKey];
  if (!tokenPromise) {
    tokenPromise = (async (): Promise<string> => {
      try {
        const validAt = now + EXPIRY_BUFFER_MS;
        let supabase: unknown = null;
        try {
          supabase = getSupabase();
        } catch {
          // No DB env: fall back to KIS only (in-memory + serialized)
        }

        if (supabase) {
          type DbFrom = {
            select: (cols: string) => {
              eq: (col: string, val: string) => { single: () => Promise<{ data: KisTokenCacheRow | null }> };
            };
            upsert: (row: Record<string, unknown>, opts: { onConflict: string }) => Promise<unknown>;
          };
          const db = supabase as {
            from: (table: string) => DbFrom;
            rpc: (name: string, params: Record<string, string>) => Promise<{ data: boolean | null }>;
          };
          const { data } = await db.from("kis_token_cache").select("token, expires_at").eq("env", cacheKey).single();
          const row = data;
          if (row?.token && row.expires_at) {
            const expiresAtMs = new Date(row.expires_at).getTime();
            if (expiresAtMs > validAt) {
              tokenCache[cacheKey] = { token: row.token, expiresAt: expiresAtMs };
              return row.token;
            }
          }

          const { data: didClaim } = await db.rpc("kis_try_claim_token_refresh", { p_env: cacheKey });
          if (didClaim === true) {
            const { token, expiresAt } = await fetchTokenFromKIS(base, appKey, appSecret);
            const expiresAtIso = new Date(expiresAt).toISOString();
            await db
              .from("kis_token_cache")
              .upsert(
                { env: cacheKey, token, expires_at: expiresAtIso, refresh_started_at: null },
                { onConflict: "env" }
              );
            tokenCache[cacheKey] = { token, expiresAt };
            return token;
          }

          for (let i = 0; i < DB_POLL_ATTEMPTS; i++) {
            await new Promise((r) => setTimeout(r, DB_POLL_MS));
            const { data: data2 } = await db
              .from("kis_token_cache")
              .select("token, expires_at")
              .eq("env", cacheKey)
              .single();
            const row2 = data2;
            if (row2?.token && row2.expires_at) {
              const expiresAtMs = new Date(row2.expires_at).getTime();
              if (expiresAtMs > validAt) {
                tokenCache[cacheKey] = { token: row2.token, expiresAt: expiresAtMs };
                return row2.token;
              }
            }
          }
        }

        const { token, expiresAt } = await fetchTokenFromKIS(base, appKey, appSecret);
        tokenCache[cacheKey] = { token, expiresAt };
        return token;
      } finally {
        delete tokenFetchPromise[cacheKey];
      }
    })();
    tokenFetchPromise[cacheKey] = tokenPromise;
  }
  return tokenPromise;
}

interface FetchOnePriceResult {
  price: number | null;
  error?: string;
  tokenExpired?: boolean;
}

interface FetchOverseasPriceResult {
  price: number | null;
  exchangeRate?: number;
  error?: string;
  tokenExpired?: boolean;
}

interface KISOverseasPriceOutput {
  last?: string;
  t_rate?: string;
  rt_cd?: string;
  msg_cd?: string;
  msg1?: string;
}

interface KISOverseasPriceResponse {
  rt_cd?: string;
  output?: KISOverseasPriceOutput;
}

/** Fetch one symbol price; returns { price, error } for diagnostics. */
async function fetchOnePrice(
  base: string,
  trIdDomestic: string,
  appKey: string,
  appSecret: string,
  accessToken: string,
  sixDigitSymbol: string
): Promise<FetchOnePriceResult> {
  const priceUrl = new URL(`${base}/uapi/domestic-stock/v1/quotations/inquire-price`);
  priceUrl.searchParams.set("FID_COND_MRKT_DIV_CODE", "J");
  priceUrl.searchParams.set("FID_INPUT_ISCD", sixDigitSymbol);

  const priceRes = await fetch(priceUrl.toString(), {
    method: "GET",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      appkey: appKey,
      appsecret: appSecret,
      tr_id: trIdDomestic,
      custtype: "P",
      "Content-Type": "application/json",
    },
  });

  if (!priceRes.ok) {
    const text = await priceRes.text().catch(() => "");
    const expired = text.includes("EGW00123");
    return { price: null, error: `HTTP ${priceRes.status}: ${text.slice(0, 200)}`, tokenExpired: expired };
  }

  const priceData = (await priceRes.json()) as KISPriceResponse;
  if (priceData.rt_cd !== "0") {
    const msg = priceData.output?.msg1 ?? "unknown";
    const msgCd = priceData.output?.msg_cd;
    const expired = msgCd === "EGW00123";
    return { price: null, error: `rt_cd=${priceData.rt_cd} msg=${msg}`, tokenExpired: expired };
  }

  const priceStr = priceData.output?.stck_prpr;
  if (priceStr == null || priceStr === "") {
    return { price: null, error: "stck_prpr is empty" };
  }

  const price = Number(priceStr);
  if (!Number.isFinite(price) || price < 0) {
    return { price: null, error: `invalid price value: ${priceStr}` };
  }
  return { price };
}

/**
 * Fetch overseas (US) stock price; returns { price (USD), exchangeRate (KRW per USD), error } for diagnostics.
 * exchangeRate는 price-detail 응답(t_rate)에만 포함된다.
 */
async function fetchOverseasPrice(
  base: string,
  path: string,
  trId: string,
  appKey: string,
  appSecret: string,
  accessToken: string,
  exchangeCode: string,
  symbol: string
): Promise<FetchOverseasPriceResult> {
  const priceUrl = new URL(`${base}${path}`);
  priceUrl.searchParams.set("AUTH", "");
  priceUrl.searchParams.set("EXCD", exchangeCode);
  priceUrl.searchParams.set("SYMB", symbol.toUpperCase());

  const priceRes = await fetch(priceUrl.toString(), {
    method: "GET",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      appkey: appKey,
      appsecret: appSecret,
      tr_id: trId,
      custtype: "P",
      "Content-Type": "application/json",
    },
  });

  if (!priceRes.ok) {
    const text = await priceRes.text().catch(() => "");
    const expired = text.includes("EGW00123");
    return { price: null, error: `HTTP ${priceRes.status}: ${text.slice(0, 200)}`, tokenExpired: expired };
  }

  const priceData = (await priceRes.json()) as KISOverseasPriceResponse;
  if (priceData.rt_cd !== "0") {
    const msg = priceData.output?.msg1 ?? "unknown";
    const msgCd = priceData.output?.msg_cd;
    const expired = msgCd === "EGW00123";
    return { price: null, error: `rt_cd=${priceData.rt_cd} msg=${msg}`, tokenExpired: expired };
  }

  const priceStr = priceData.output?.last;
  const rateStr = priceData.output?.t_rate;

  if (priceStr == null || priceStr === "") {
    return { price: null, error: "last (price) is empty" };
  }

  const priceUSD = Number(priceStr);
  if (!Number.isFinite(priceUSD) || priceUSD < 0) {
    return { price: null, error: `invalid price value: ${priceStr}` };
  }

  // 환율이 비었거나 잘못된 값이면 가격(USD)은 그대로 두고 환율만 버린다 → 원화 환산가는 null.
  const rate = rateStr ? Number(rateStr) : NaN;
  const exchangeRate = Number.isFinite(rate) && rate > 0 ? rate : undefined;

  return { price: priceUSD, exchangeRate };
}

/**
 * 요청자가 로그인한 사용자(익명 로그인 포함)인지 확인한다.
 * verify_jwt는 공개 anon 키로 만든 JWT도 통과시키므로, 실제 사용자 세션인지 Auth 서버에 한 번 더 확인한다.
 */
async function isSignedInUser(req: Request): Promise<boolean> {
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!jwt) return false;
  try {
    const auth = (getSupabase() as unknown as {
      auth: { getUser: (jwt: string) => Promise<{ data: { user: { id: string } | null }; error: unknown }> };
    }).auth;
    const { data, error } = await auth.getUser(jwt);
    return !error && !!data.user?.id;
  } catch {
    return false;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  if (!(await isSignedInUser(req))) {
    return jsonResponse({ error: "Unauthorized: sign-in required" }, 401);
  }

  try {
    let body: ReqBody = {};
    try {
      body = (await req.json()) as ReqBody;
    } catch {
      return jsonResponse({ error: "Invalid JSON body" }, 400);
    }

    const demo = Boolean(body.demo);

    // Parse items batch (new format with market info)
    const items = Array.isArray(body.items) ? body.items : [];
    const hasItems = items.length > 0;

    // Legacy: single symbol or symbols array (KR only)
    const rawSymbol = typeof body.symbol === "string" ? body.symbol.trim() : "";
    const symbol = toSixDigitSymbol(rawSymbol);
    const symbolsRaw = Array.isArray(body.symbols)
      ? (body.symbols as string[]).map((s) => (typeof s === "string" ? s.trim() : "")).filter(Boolean)
      : [];
    const symbols = symbolsRaw.map(toSixDigitSymbol);
    const isLegacyBatch = symbols.length > 0;

    if (!hasItems && !isLegacyBatch && !rawSymbol) {
      return jsonResponse({ error: "symbol, symbols, or items is required" }, 400);
    }

    const appKey = demo ? Deno.env.get("MOK_KIS_APP_KEY") : Deno.env.get("KIS_APP_KEY");
    const appSecret = demo ? Deno.env.get("MOK_KIS_APP_SECRET") : Deno.env.get("KIS_APP_SECRET");

    if (!appKey || !appSecret) {
      return jsonResponse(
        { error: demo ? "MOK_KIS_APP_KEY / MOK_KIS_APP_SECRET not set" : "KIS_APP_KEY / KIS_APP_SECRET not set" },
        500
      );
    }

    const base = demo ? KIS_DEMO_BASE : KIS_REAL_BASE;
    const trIdDomestic = demo ? TR_ID_DEMO_DOMESTIC : TR_ID_REAL_DOMESTIC;
    const overseasPath = demo ? OVERSEAS_PRICE_PATH : OVERSEAS_PRICE_DETAIL_PATH;
    const trIdOverseas = demo ? TR_ID_DEMO_OVERSEAS : TR_ID_REAL_OVERSEAS_DETAIL;

    try {
      let accessToken = await getAccessToken(base, appKey, appSecret, demo);

      // New batch format with market info (items)
      if (hasItems) {
        // quotes: 통화 정보가 포함된 시세 (신규 클라이언트용)
        // prices: 각 시장 통화 기준 가격 (KR=원, US=달러). 구버전 클라이언트 호환용
        const quotes: Record<string, Quote> = {};
        const prices: Record<string, number | null> = {};
        const errors: Record<string, string> = {};
        let tokenRefreshed = false;

        for (const item of items) {
          const itemSymbol = item.symbol.trim();
          const itemMarket = item.market ?? "KR";
          const key = `${itemMarket}:${itemSymbol}`;

          try {
            if (itemMarket === "KR") {
              const normalizedSymbol = toSixDigitSymbol(itemSymbol);
              const result = await fetchOnePrice(base, trIdDomestic, appKey, appSecret, accessToken, normalizedSymbol);

              let final = result;
              if (result.tokenExpired && !tokenRefreshed) {
                accessToken = await forceRefreshToken(base, appKey, appSecret, demo);
                tokenRefreshed = true;
                final = await fetchOnePrice(base, trIdDomestic, appKey, appSecret, accessToken, normalizedSymbol);
              }
              prices[key] = final.price;
              quotes[key] = { price: final.price, currency: "KRW", krwPrice: final.price };
              if (final.error) errors[key] = final.error;
            } else if (itemMarket === "US") {
              const exchangeCode = getExchangeCode(item.exchange);
              const fetchUS = () =>
                fetchOverseasPrice(base, overseasPath, trIdOverseas, appKey, appSecret, accessToken, exchangeCode, itemSymbol);
              let final = await fetchUS();
              if (final.tokenExpired && !tokenRefreshed) {
                accessToken = await forceRefreshToken(base, appKey, appSecret, demo);
                tokenRefreshed = true;
                final = await fetchUS();
              }
              // 가격은 USD 그대로 두고, 환율이 있을 때만 원화 환산가를 함께 내려준다.
              const krwPrice =
                final.price != null && final.exchangeRate != null ? final.price * final.exchangeRate : null;
              prices[key] = final.price;
              quotes[key] = {
                price: final.price,
                currency: "USD",
                krwPrice,
                ...(final.exchangeRate != null ? { exchangeRate: final.exchangeRate } : {}),
              };
              if (final.error) errors[key] = final.error;
            }
          } catch (e) {
            const message = e instanceof Error ? e.message : String(e);
            errors[key] = message;
            prices[key] = null;
            quotes[key] = { price: null, currency: itemMarket === "US" ? "USD" : "KRW", krwPrice: null };
          }
        }

        const resp: Record<string, unknown> = { quotes, prices };
        if (Object.keys(errors).length > 0) resp.errors = errors;
        return jsonResponse(resp, 200);
      }

      // Legacy batch format (symbols array, KR only)
      if (isLegacyBatch) {
        const prices: Record<string, number | null> = {};
        const errors: Record<string, string> = {};
        // Fetch first symbol to detect expired token early
        const firstResult = await fetchOnePrice(base, trIdDomestic, appKey, appSecret, accessToken, symbols[0]);
        if (firstResult.tokenExpired) {
          // Token expired at KIS side — force refresh and retry all
          accessToken = await forceRefreshToken(base, appKey, appSecret, demo);
          for (const sym of symbols) {
            const result = await fetchOnePrice(base, trIdDomestic, appKey, appSecret, accessToken, sym);
            prices[sym] = result.price;
            if (result.error) errors[sym] = result.error;
          }
        } else {
          prices[symbols[0]] = firstResult.price;
          if (firstResult.error) errors[symbols[0]] = firstResult.error;
          for (let i = 1; i < symbols.length; i++) {
            const result = await fetchOnePrice(base, trIdDomestic, appKey, appSecret, accessToken, symbols[i]);
            prices[symbols[i]] = result.price;
            if (result.error) errors[symbols[i]] = result.error;
          }
        }
        const resp: Record<string, unknown> = { prices };
        if (Object.keys(errors).length > 0) resp.errors = errors;
        return jsonResponse(resp, 200);
      }

      const result = await fetchOnePrice(base, trIdDomestic, appKey, appSecret, accessToken, symbol);
      if (result.tokenExpired) {
        accessToken = await forceRefreshToken(base, appKey, appSecret, demo);
        const retry = await fetchOnePrice(base, trIdDomestic, appKey, appSecret, accessToken, symbol);
        if (retry.price === null) {
          return jsonResponse({ error: retry.error ?? "KIS price unavailable after token refresh" }, 502);
        }
        return jsonResponse({ price: retry.price }, 200);
      }
      if (result.price === null) {
        return jsonResponse({ error: result.error ?? "KIS price unavailable or invalid" }, 502);
      }
      return jsonResponse({ price: result.price }, 200);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      return jsonResponse({ error: message }, 502);
    }
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return jsonResponse({ error: `kis-kr-price: ${message}` }, 502);
  }
});
