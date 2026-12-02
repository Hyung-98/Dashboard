import { supabase, getCurrentUserId } from "@/lib/supabase";
import { toLocalDateKey } from "@/lib/date";
import { queryKeys } from "./queryKeys";
import type { AssetBalance, AssetWithCategory, TransferWithAssets } from "@/types/domain";
import type { Insertable, Updatable } from "@/types/database";

export async function fetchAssets(): Promise<AssetWithCategory[]> {
  const { data, error } = await supabase
    .from("assets")
    .select("*, categories(id, name, type)")
    .order("updated_at", { ascending: false });

  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as AssetWithCategory[];
}

export async function createAsset(payload: Omit<Insertable<"assets">, "id" | "updated_at" | "user_id">): Promise<void> {
  const userId = await getCurrentUserId();
  if (!userId) throw new Error("로그인이 필요합니다.");
  const row: Insertable<"assets"> = {
    ...payload,
    updated_at: toLocalDateKey(new Date()), // DATE 컬럼: 현지 날짜 (계좌·카드는 기준일)
    user_id: userId,
  };
  const { error } = await supabase.from("assets").insert(row as never);
  if (error) throw new Error(error.message);
}

export async function updateAsset(id: string, payload: Updatable<"assets">): Promise<void> {
  const { error } = await supabase
    .from("assets")
    .update(payload as never)
    .eq("id", id);
  if (error) throw new Error(error.message);
}

/** 실제 잔액 맞추기: 기준 잔액을 지금 금액으로, 기준일을 오늘로 */
export async function reconcileAsset(id: string, amount: number): Promise<void> {
  await updateAsset(id, { amount, updated_at: toLocalDateKey(new Date()) });
}

export async function deleteAsset(id: string): Promise<void> {
  const { error } = await supabase.from("assets").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

export async function fetchAssetBalances(): Promise<AssetBalance[]> {
  const { data, error } = await supabase.from("asset_balances").select("*");
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as AssetBalance[]).map((b) => ({
    ...b,
    balance: Number(b.balance),
    next_billing_amount: b.next_billing_amount == null ? null : Number(b.next_billing_amount),
  }));
}

export const RECENT_TRANSFERS_LIMIT = 20;

export async function fetchRecentTransfers(): Promise<TransferWithAssets[]> {
  const { data, error } = await supabase
    .from("transfers")
    .select(
      "*, from_asset:assets!transfers_from_asset_id_fkey(id, name, kind), to_asset:assets!transfers_to_asset_id_fkey(id, name, kind)"
    )
    .order("occurred_at", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(RECENT_TRANSFERS_LIMIT);
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as TransferWithAssets[];
}

export async function createTransfer(
  payload: Pick<Insertable<"transfers">, "from_asset_id" | "to_asset_id" | "amount" | "occurred_at" | "memo">
): Promise<void> {
  const userId = await getCurrentUserId();
  if (!userId) throw new Error("로그인이 필요합니다.");
  const row: Insertable<"transfers"> = { ...payload, source: "manual", user_id: userId };
  const { error } = await supabase.from("transfers").insert(row as never);
  if (error) throw new Error(error.message);
}

export async function deleteTransfer(id: string): Promise<void> {
  const { error } = await supabase.from("transfers").delete().eq("id", id).eq("source", "manual");
  if (error) throw new Error(error.message);
}

export { queryKeys as assetQueryKeys };
