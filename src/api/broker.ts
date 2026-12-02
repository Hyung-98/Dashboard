import { supabase } from "@/lib/supabase";
import type { BrokerId } from "@/types/database";

export interface BrokerRun {
  broker: BrokerId;
  started_at: string;
  finished_at: string | null;
  status: "running" | "ok" | "error";
  error_code: string | null;
  holdings_count: number | null;
}

export interface BrokerStatus {
  /** 소유자만 true. 다른 사용자(익명 체험 포함)는 false */
  enabled: boolean;
  brokers?: Partial<Record<BrokerId, { configured: boolean; supported?: boolean }>>;
  lastRuns?: Partial<Record<BrokerId, BrokerRun>>;
}

export interface BrokerSyncResult {
  ok: true;
  holdings: number;
  warnings: string[];
}

/** 연동을 쓸 수 있는지. 함수가 없거나 오류면 조용히 '꺼짐'으로 본다 (다른 사용자의 화면은 그대로). */
export async function fetchBrokerStatus(): Promise<BrokerStatus> {
  const { data, error } = await supabase.functions.invoke("broker-sync", { body: { action: "status" } });
  if (error || !data || typeof data !== "object") return { enabled: false };
  return data as BrokerStatus;
}

/** 서버가 준 오류 코드를 꺼낸다 (예: cooldown, auth_failed). 없으면 upstream_error */
async function errorCodeOf(error: unknown): Promise<string> {
  const context = (error as { context?: unknown } | null)?.context;
  if (context instanceof Response) {
    try {
      const body = (await context.clone().json()) as { error?: unknown };
      if (typeof body.error === "string") return body.error;
    } catch {
      // 본문이 JSON이 아니면 아래 기본값
    }
  }
  return "upstream_error";
}

export class BrokerSyncError extends Error {
  constructor(public readonly code: string) {
    super(code);
  }
}

export async function syncBroker(broker: BrokerId): Promise<BrokerSyncResult> {
  const { data, error } = await supabase.functions.invoke("broker-sync", { body: { action: "sync", broker } });
  if (error) throw new BrokerSyncError(await errorCodeOf(error));
  const body = data as BrokerSyncResult | { ok: false; error?: string };
  if (!body || body.ok !== true) throw new BrokerSyncError((body as { error?: string })?.error ?? "upstream_error");
  return body;
}
