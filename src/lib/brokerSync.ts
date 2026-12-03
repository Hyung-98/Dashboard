import type { BrokerId } from "@/types/database";

export const BROKER_LABEL: Record<BrokerId, string> = { nh: "나무", toss: "토스" };

const ERROR_MESSAGE: Record<string, string> = {
  not_configured: "키가 등록되지 않았어요. Supabase의 Edge Function 비밀값을 확인해 주세요.",
  auth_failed: "증권사 인증에 실패했어요. 앱키·시크릿이 맞는지, 만료되지 않았는지 확인해 주세요.",
  ip_not_allowed: "증권사가 허용하지 않은 IP에서 호출했어요. 고정 IP 프록시(TOSS_PROXY_URL)를 등록하고, 그 프록시의 IP를 토스증권 WTS 설정 > Open API > 허용 IP 관리에 넣어 주세요.",
  rate_limited: "증권사 호출 한도에 걸렸어요. 잠시 뒤에 다시 시도해 주세요.",
  cooldown: "방금 가져왔어요. 1분 뒤에 다시 시도해 주세요.",
  incomplete: "증권사 응답이 완전하지 않아 반영하지 않았어요. 기존 값은 그대로예요.",
  not_supported: "아직 지원하지 않는 증권사예요.",
  forbidden: "이 계정에서는 증권 계좌 연동을 쓸 수 없어요.",
  upstream_error: "증권사에서 가져오지 못했어요. 기존 값은 그대로예요.",
};

export function brokerErrorMessage(code: string | null | undefined): string {
  return ERROR_MESSAGE[code ?? ""] ?? ERROR_MESSAGE.upstream_error!;
}

const WARNING_MESSAGE: Record<string, string> = {
  usd_cash_omitted: "달러 예수금은 환율을 받지 못해 예수금에서 뺐어요.",
  other_market_skipped: "국내·미국 외 시장의 종목은 담을 곳이 없어 건너뛰었어요.",
};

/** 비밀값이 없을 때 화면에 보여 줄 등록할 이름 */
export const BROKER_SECRET_NAMES: Record<BrokerId, string> = {
  nh: "NH_PLUG_APP_KEY, NH_PLUG_APP_SECRET",
  toss: "TOSS_CLIENT_ID, TOSS_CLIENT_SECRET",
};

export function brokerWarningMessage(code: string): string {
  return WARNING_MESSAGE[code] ?? code;
}

/** 직접 입력한 종목과 증권사에서 가져온 종목이 겹치는 것 (둘 다 두면 두 번 더해진다) */
export function duplicatedSymbols(
  holdings: { market: string; symbol: string; source?: string | null }[]
): string[] {
  const manual = new Set<string>();
  const synced = new Set<string>();
  for (const h of holdings) {
    const key = `${h.market}:${h.symbol}`;
    if ((h.source ?? "manual") === "manual") manual.add(key);
    else synced.add(key);
  }
  return [...manual].filter((k) => synced.has(k)).map((k) => k.split(":")[1]!);
}
