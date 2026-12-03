/**
 * 증권 계좌 동기화 (나무·토스). 설계: docs/superpowers/specs/2026-12-02-broker-sync-design.md
 *
 * POST { action: "status" }                        → { enabled, brokers, lastRuns }
 * POST { action: "sync", broker: "nh" | "toss" }   → { ok, holdings, warnings } 또는 { ok: false, error }
 *
 * 🔒 로그인한 사용자 중에서도 BROKER_OWNER_USER_ID(소유자)만 쓸 수 있다. 다른 사용자에게는 enabled: false / 403.
 * 🔒 증권사 키는 Edge Function 비밀값에서만 읽는다. 응답 원문·토큰·계좌번호는 로그·응답에 남기지 않는다.
 */
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "../_shared/cors.ts";
import { fetchNhSync } from "./nh.ts";
import { fetchTossSync } from "./toss.ts";
import { parseProxyUrl } from "./proxy.ts";
import { SyncError, type SyncErrorCode, type SyncResult } from "./types.ts";

type Broker = "nh" | "toss";

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function service() {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("supabase env missing");
  return createClient(url, key, { auth: { persistSession: false } });
}

type Db = ReturnType<typeof service>;

/** 요청자의 사용자 id (Auth 서버로 확인). verify_jwt만으로는 anon 키 JWT도 통과하므로 한 번 더 확인한다. */
async function requestUserId(db: Db, req: Request): Promise<string | null> {
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!jwt) return null;
  try {
    const { data, error } = await db.auth.getUser(jwt);
    return error ? null : (data.user?.id ?? null);
  } catch {
    return null;
  }
}

function isOwner(userId: string): boolean {
  const owner = (Deno.env.get("BROKER_OWNER_USER_ID") ?? "").trim();
  return owner.length > 0 && owner === userId;
}

function nhKeys(): { appKey: string; appSecret: string } | null {
  const appKey = Deno.env.get("NH_PLUG_APP_KEY") ?? "";
  const appSecret = Deno.env.get("NH_PLUG_APP_SECRET") ?? "";
  return appKey && appSecret ? { appKey, appSecret } : null;
}

function tossKeys(): { clientId: string; clientSecret: string } | null {
  const clientId = Deno.env.get("TOSS_CLIENT_ID") ?? "";
  const clientSecret = Deno.env.get("TOSS_CLIENT_SECRET") ?? "";
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

/**
 * 토스 호출에 쓸 fetch. TOSS_PROXY_URL(고정 IP 프록시, 예: Fixie)이 있으면 그 프록시를 거친다.
 * 토스는 허용 IP에서 온 호출만 받는데 Edge Function은 고정 IP가 없기 때문이다. 나무는 IP 제한이 없어 바로 부른다.
 * 프록시 주소에는 비밀번호가 있으므로 로그에 남기지 않는다.
 */
function tossFetch(): typeof fetch {
  const proxy = parseProxyUrl(Deno.env.get("TOSS_PROXY_URL"));
  if (!proxy) return fetch;
  if (typeof Deno.createHttpClient !== "function") {
    // 런타임이 프록시 클라이언트를 지원하지 않으면 바로 부르지 않고 실패로 알린다 (어차피 IP 차단된다)
    console.error("broker-sync toss proxy unsupported");
    throw new SyncError("upstream_error");
  }
  const client = Deno.createHttpClient({ proxy });
  return (input, init) => fetch(input, { ...(init ?? {}), client });
}

/** 키를 바꾸면 캐시된 토큰을 쓰지 않도록, 앱키(토스는 클라이언트 id)의 해시만 캐시 키로 쓴다 (원문은 저장하지 않음) */
async function keyHash(appKey: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(appKey));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 16);
}

async function lastRuns(db: Db, userId: string) {
  const { data } = await db
    .from("broker_sync_runs")
    .select("broker, started_at, finished_at, status, error_code, holdings_count")
    .eq("user_id", userId)
    .order("started_at", { ascending: false })
    .limit(20);
  const latest: Partial<Record<Broker, unknown>> = {};
  for (const r of data ?? []) {
    const b = r.broker as Broker;
    if (!latest[b]) latest[b] = r;
  }
  return latest;
}

/** 토큰 캐시 RPC (private.broker_token_cache) — 증권사별로 한 행 */
function tokenCache(db: Db, broker: Broker, hash: string) {
  return {
    getCachedToken: async () => {
      const { data } = await db.rpc("broker_token_get", { p_broker: broker, p_key_hash: hash });
      return typeof data === "string" && data ? data : null;
    },
    putCachedToken: async (token: string, expiresAt: Date) => {
      await db.rpc("broker_token_put", {
        p_broker: broker,
        p_key_hash: hash,
        p_token: token,
        p_expires_at: expiresAt.toISOString(),
      });
    },
    clearCachedToken: async () => {
      await db.rpc("broker_token_clear", { p_broker: broker });
    },
  };
}

async function fetchBroker(db: Db, broker: Broker): Promise<SyncResult> {
  if (broker === "nh") {
    const keys = nhKeys();
    if (!keys) throw new SyncError("not_configured");
    return fetchNhSync({ fetch, ...keys, ...tokenCache(db, "nh", await keyHash(keys.appKey)) });
  }
  const keys = tossKeys();
  if (!keys) throw new SyncError("not_configured");
  return fetchTossSync({ fetch: tossFetch(), ...keys, ...tokenCache(db, "toss", await keyHash(keys.clientId)) });
}

async function syncBroker(db: Db, userId: string, broker: Broker) {
  const result = await fetchBroker(db, broker);
  const { data: count, error } = await db.rpc("broker_apply_sync", {
    p_user: userId,
    p_broker: broker,
    p_accounts: result.accounts,
  });
  if (error) throw new SyncError("upstream_error");
  return { holdings: Number(count ?? 0), warnings: result.warnings };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  let db: Db;
  try {
    db = service();
  } catch {
    return json({ error: "server_misconfigured" }, 500);
  }

  const userId = await requestUserId(db, req);
  if (!userId) return json({ error: "unauthorized" }, 401);

  let body: { action?: string; broker?: string } = {};
  try {
    body = await req.json();
  } catch {
    return json({ error: "invalid_body" }, 400);
  }

  if (body.action === "status") {
    if (!isOwner(userId)) return json({ enabled: false });
    return json({
      enabled: true,
      brokers: {
        nh: { configured: nhKeys() !== null },
        toss: { configured: tossKeys() !== null, proxy: parseProxyUrl(Deno.env.get("TOSS_PROXY_URL")) !== null },
      },
      lastRuns: await lastRuns(db, userId),
    });
  }

  if (body.action !== "sync") return json({ error: "invalid_action" }, 400);
  if (!isOwner(userId)) return json({ error: "forbidden" }, 403);
  if (body.broker !== "nh" && body.broker !== "toss") {
    return json({ ok: false, error: "not_supported" satisfies SyncErrorCode }, 400);
  }
  const broker: Broker = body.broker;

  let runId: string | null = null;
  try {
    const { data, error } = await db.rpc("broker_sync_begin", { p_user: userId, p_broker: broker });
    if (error) {
      const cooldown = (error.message ?? "").includes("cooldown");
      return json({ ok: false, error: cooldown ? "cooldown" : "upstream_error" }, cooldown ? 429 : 500);
    }
    runId = data as string;

    const out = await syncBroker(db, userId, broker);
    await db.rpc("broker_sync_finish", { p_run: runId, p_status: "ok", p_error_code: null, p_holdings_count: out.holdings });
    return json({ ok: true, ...out });
  } catch (e) {
    const code: SyncErrorCode = e instanceof SyncError ? e.code : "upstream_error";
    // 원인 객체·응답 원문은 남기지 않고 코드만 남긴다
    console.error(`broker-sync ${broker} failed: ${code}`);
    if (runId) {
      await db.rpc("broker_sync_finish", { p_run: runId, p_status: "error", p_error_code: code, p_holdings_count: null });
    }
    const status = code === "not_configured" ? 400 : code === "rate_limited" ? 429 : 502;
    return json({ ok: false, error: code }, status);
  }
});
