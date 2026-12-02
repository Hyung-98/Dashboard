/**
 * 나무(NH투자증권) PLUG — 조회 전용 어댑터.
 * 스펙: NH 공식 저장소 PLUG-OpenAPI/nhplug-sdk, nhplug-mcp(specs/*.openapi.json).
 *
 * 🔒 호출할 수 있는 경로는 NH_ALLOWED_PATHS뿐이다. 주문 경로는 이 파일에 없다.
 * 🔒 토큰은 재발급할 때마다 NH가 보안 알림을 보내므로, 만료 전까지 캐시를 재사용하고 401일 때만 다시 발급한다.
 * 🔒 응답 원문·토큰·계좌번호는 로그로 남기지 않는다(오류는 SyncError 코드로만).
 */
import { SyncError, accountLabels, mergeHoldings, toNumber, type SyncAccount, type SyncHolding, type SyncResult } from "./types.ts";

export const NH_BASE_URL = "https://api.nhplug.com:8443";

export const NH_ALLOWED_PATHS = [
  "/oauth2/token",
  "/n2/acctinfo",
  "/krstock/inquiry/v1/balance",
  "/gbstock/inquiry/v1/balance",
] as const;
export type NhPath = (typeof NH_ALLOWED_PATHS)[number];

/** 운영 계좌 구분 (03은 모의투자라 운영 호스트에서 쓸 수 없다) */
const LIVE_ACCOUNT_TYPES = new Set(["01", "02"]);
const MAX_PAGES = 20;
/**
 * cts_flag 헤더 없이 응답코드로만 "다음 페이지 있음"을 알리는 경우 (NH SDK 종료 판정 규칙, 실측).
 * 성공 여부를 rsp_cd로 판정하지 않는다 — 연속조회 판단에만 쓴다.
 */
const CONTINUE_CODES = new Set(["00165", "00218"]);

type Json = Record<string, unknown>;

// ---------------------------------------------------------------- 응답 매핑 (순수 함수)

/** /n2/acctinfo → 운영 계좌번호 목록 */
export function parseNhAccounts(body: Json): string[] {
  const rows = Array.isArray(body.Output_0) ? (body.Output_0 as Json[]) : null;
  if (!rows) throw new SyncError("incomplete");
  const out: string[] = [];
  for (const r of rows) {
    const type = String(r.acct_type ?? "").trim();
    const no = String(r.acct_no ?? "").trim();
    if (no && LIVE_ACCOUNT_TYPES.has(type) && !out.includes(no)) out.push(no);
  }
  return out;
}

/** 국내 종목코드: 'A005930' 같은 접두어를 떼고 6자리 코드만 */
export function normalizeKrSymbol(code: unknown): string {
  const s = String(code ?? "").trim().toUpperCase();
  return /^A\d{6}$/.test(s) ? s.slice(1) : s;
}

/** 국내 잔고 → 예수금(dca)과 보유 종목 */
export function parseNhKrBalance(output0: Json, output1: Json[]): { cash: number; holdings: SyncHolding[] } {
  const cash = toNumber(output0.dca);
  if (!Number.isFinite(cash)) throw new SyncError("incomplete");
  const holdings: SyncHolding[] = [];
  for (const r of output1) {
    const symbol = normalizeKrSymbol(r.iem_cd);
    const quantity = toNumber(r.itg_bnc_qty);
    const avg = toNumber(r.phs_pr);
    if (!symbol || !Number.isFinite(quantity) || !Number.isFinite(avg)) throw new SyncError("incomplete");
    if (quantity <= 0) continue; // 오늘 다 판 종목 등
    holdings.push({ market: "KR", symbol, name: String(r.iem_nm ?? "").trim() || null, quantity, average_buy_price: avg });
  }
  return { cash, holdings };
}

/** 해외(미국) 잔고 → 보유 종목, 달러 예수금, 매매기준환율 */
export function parseNhUsBalance(
  output0: Json,
  output1: Json[]
): { holdings: SyncHolding[]; usdCash: number; usdKrw: number | null } {
  const usdCash = toNumber(output0.fc_dca);
  const holdings: SyncHolding[] = [];
  let usdKrw: number | null = null;
  for (const r of output1) {
    const nation = String(r.fc_sec_trd_nat_cd ?? r.fc_mkt_dit_cd ?? "").trim();
    if (nation && nation !== "200") continue; // 미국만
    const symbol = String(r.iem_cd ?? "").trim().toUpperCase();
    const quantity = toNumber(r.cns_bse_bnc_qty);
    const avg = toNumber(r.fc_avg_phs_pr);
    if (!symbol || !Number.isFinite(quantity) || !Number.isFinite(avg)) throw new SyncError("incomplete");
    const rate = toNumber(r.tdt_sby_bse_xcg_rt);
    if (Number.isFinite(rate) && rate > 0) usdKrw = rate;
    if (quantity <= 0) continue;
    holdings.push({ market: "US", symbol, name: String(r.iem_nm ?? "").trim() || null, quantity, average_buy_price: avg });
  }
  return { holdings, usdCash: Number.isFinite(usdCash) ? usdCash : 0, usdKrw };
}

/** 계좌별 국내·해외 결과를 broker_apply_sync 형식으로 묶는다 */
export function buildNhResult(
  accounts: { accountNo: string; kr: ReturnType<typeof parseNhKrBalance>; us: ReturnType<typeof parseNhUsBalance> }[]
): SyncResult {
  const labels = accountLabels(accounts.map((a) => a.accountNo));
  const warnings = new Set<string>();
  const out: SyncAccount[] = accounts.map((a, i) => {
    let cash = a.kr.cash;
    if (a.us.usdCash > 0) {
      if (a.us.usdKrw) cash += Math.round(a.us.usdCash * a.us.usdKrw);
      else warnings.add("usd_cash_omitted"); // 환율을 모르면 달러 예수금은 빼고 알린다
    }
    return { account: labels[i]!, cash, holdings: mergeHoldings([...a.kr.holdings, ...a.us.holdings]) };
  });
  return { accounts: out, warnings: [...warnings] };
}

// ---------------------------------------------------------------- 호출

export interface NhDeps {
  fetch: typeof fetch;
  appKey: string;
  appSecret: string;
  /** 캐시된 토큰 (없으면 null) */
  getCachedToken: () => Promise<string | null>;
  putCachedToken: (token: string, expiresAt: Date) => Promise<void>;
  clearCachedToken: () => Promise<void>;
  sleep?: (ms: number) => Promise<void>;
}

function assertAllowed(path: string): asserts path is NhPath {
  if (!(NH_ALLOWED_PATHS as readonly string[]).includes(path)) {
    throw new Error(`nh path not allowed: ${path}`);
  }
}

async function issueToken(deps: NhDeps): Promise<string> {
  const path = "/oauth2/token";
  assertAllowed(path);
  const url = new URL(`${NH_BASE_URL}${path}`);
  url.searchParams.set("appkey", deps.appKey);
  url.searchParams.set("appsecretkey", deps.appSecret);
  url.searchParams.set("grant_type", "client_credentials");
  url.searchParams.set("scope", "oob");
  const res = await deps.fetch(url, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    signal: AbortSignal.timeout(10_000),
  });
  if (res.status === 429) throw new SyncError("rate_limited");
  if (!res.ok) throw new SyncError("auth_failed");
  const body = (await res.json()) as Json;
  const token = typeof body.access_token === "string" ? body.access_token : "";
  if (!token) throw new SyncError("auth_failed");
  const expiresIn = toNumber(body.expires_in);
  const expiresAt = new Date(Date.now() + (Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 86_400) * 1000);
  await deps.putCachedToken(token, expiresAt);
  return token;
}

async function getToken(deps: NhDeps, force: boolean): Promise<string> {
  if (!force) {
    const cached = await deps.getCachedToken();
    if (cached) return cached;
  }
  return issueToken(deps);
}

/**
 * POST {"Input_0": input} → (본문, 연속조회 헤더). 401이면 토큰을 한 번만 다시 받는다. 429는 재시도하지 않는다.
 * 초당 약 5회 한도라 호출 사이를 띄운다.
 */
async function call(
  deps: NhDeps,
  path: NhPath,
  input: Json,
  page?: { cts: string; ctsFlag: string }
): Promise<{ body: Json; cts: string | null; ctsFlag: string | null }> {
  assertAllowed(path);
  const sleep = deps.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  let force = false;
  for (let attempt = 0; attempt < 2; attempt++) {
    const headers: Record<string, string> = {
      authorization: `Bearer ${await getToken(deps, force)}`,
      "content-type": "application/json; charset=UTF-8",
    };
    if (page) {
      headers.cts = page.cts;
      if (page.ctsFlag) headers.cts_flag = page.ctsFlag;
    }
    await sleep(250);
    const res = await deps.fetch(`${NH_BASE_URL}${path}`, {
      method: "POST",
      headers,
      body: JSON.stringify({ Input_0: input }),
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status === 401 && attempt === 0) {
      await deps.clearCachedToken();
      force = true;
      continue;
    }
    if (res.status === 401 || res.status === 403) throw new SyncError("auth_failed");
    if (res.status === 429) throw new SyncError("rate_limited");
    if (!res.ok) throw new SyncError("upstream_error");
    const body = (await res.json()) as Json;
    return {
      body,
      cts: (res.headers.get("cts") ?? "").trim() || null,
      ctsFlag: (res.headers.get("cts_flag") ?? "").trim().toUpperCase() || null,
    };
  }
  throw new SyncError("auth_failed");
}

/**
 * 다음 페이지가 있는지 (NH SDK의 종료 판정 규칙과 같음).
 * cts가 없거나 직전과 같으면 끝, cts_flag N이면 끝, Y면 계속, 없으면 rsp_cd가 연속조회 코드일 때만 계속.
 */
export function hasNextPage(cts: string | null, ctsFlag: string | null, rspCd: unknown, prevCts: string | undefined): boolean {
  if (!cts || cts === prevCts) return false;
  if (ctsFlag === "N") return false;
  if (ctsFlag === "Y") return true;
  return CONTINUE_CODES.has(String(rspCd ?? "").trim());
}

/**
 * 잔고처럼 Output_0(요약) + Output_1(목록)인 응답을 연속조회로 끝까지 모은다.
 * HTTP 200이어도 업무 실패일 수 있으므로(성공 여부는 rsp_cd로 판정할 수 없다), 기대한 모양이 아니면 반영하지 않는다:
 * Output_0은 객체, Output_1은 배열(비어 있어도 됨)이어야 한다. 목록이 아예 없으면 보유 종목이 없는 것으로 보지 않는다.
 */
async function callAllPages(deps: NhDeps, path: NhPath, input: Json): Promise<{ output0: Json; output1: Json[] }> {
  let output0: Json | null = null;
  const output1: Json[] = [];
  let page: { cts: string; ctsFlag: string } | undefined;
  for (let i = 0; i < MAX_PAGES; i++) {
    const { body, cts, ctsFlag } = await call(deps, path, input, page);
    const o0 = body.Output_0;
    if (!o0 || typeof o0 !== "object" || Array.isArray(o0)) throw new SyncError("incomplete");
    output0 ??= o0 as Json;
    const o1 = body.Output_1;
    if (!Array.isArray(o1)) throw new SyncError("incomplete");
    output1.push(...(o1 as Json[]));
    if (!hasNextPage(cts, ctsFlag, body.rsp_cd, page?.cts)) return { output0, output1 };
    page = { cts: cts!, ctsFlag: ctsFlag ?? "" };
  }
  // 페이지가 너무 많으면 일부만 받은 것이므로 반영하지 않는다
  throw new SyncError("incomplete");
}

/** 나무 계좌 전체의 보유 종목·예수금을 가져온다 (조회만) */
export async function fetchNhSync(deps: NhDeps): Promise<SyncResult> {
  const { body } = await call(deps, "/n2/acctinfo", {});
  const accountNos = parseNhAccounts(body);
  const accounts = [];
  for (const accountNo of accountNos) {
    const krRaw = await callAllPages(deps, "/krstock/inquiry/v1/balance", {
      act_no: accountNo,
      bnc_bse_cd: "5",
      ltg_aot_dit_cd: "9",
      aet_bse: "2",
      qut_dit_cd: "UNT",
      aly_qut_cd: "1",
    });
    const usRaw = await callAllPages(deps, "/gbstock/inquiry/v1/balance", {
      act_no: accountNo,
      qut_iqr_dit_cd: "9",
      fc_sec_trd_nat_cd: "200",
      cur_cd: "USD",
      xns_dit_cd: "1",
    });
    accounts.push({
      accountNo,
      kr: parseNhKrBalance(krRaw.output0, krRaw.output1),
      us: parseNhUsBalance(usRaw.output0, usRaw.output1),
    });
  }
  return buildNhResult(accounts);
}
