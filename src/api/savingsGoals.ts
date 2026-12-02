import { supabase, getCurrentUserId } from "@/lib/supabase";
import { queryKeys } from "./queryKeys";
import type { Tables } from "@/types/database";
import type { Insertable, Updatable } from "@/types/database";

export type SavingsGoal = Tables<"savings_goals">;

export async function fetchSavingsGoals(): Promise<SavingsGoal[]> {
  const userId = await getCurrentUserId();
  if (!userId) return [];
  const { data, error } = await supabase
    .from("savings_goals")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as SavingsGoal[];
}

export async function createSavingsGoal(
  payload: Omit<Insertable<"savings_goals">, "id" | "created_at" | "updated_at" | "user_id">
): Promise<string> {
  const userId = await getCurrentUserId();
  if (!userId) throw new Error("로그인이 필요합니다.");
  const row: Insertable<"savings_goals"> = {
    ...payload,
    user_id: userId,
  };
  const { data, error } = await supabase.from("savings_goals").insert(row as never).select("id").single();
  if (error) throw new Error(error.message);
  return (data as { id: string }).id;
}

/**
 * 목표에 연결할 저축 계좌를 정한다. assetIds는 이 목표에 연결하고(다른 목표에 있던 계좌는 옮겨 온다),
 * 지금 이 목표에 연결돼 있지만 assetIds에 없는 계좌는 연결을 푼다.
 */
export async function linkSavingsAccounts(goalId: string, assetIds: string[], currentlyLinked: string[]): Promise<void> {
  const removed = currentlyLinked.filter((id) => !assetIds.includes(id));
  if (removed.length > 0) {
    const { error } = await supabase
      .from("assets")
      .update({ savings_goal_id: null } as never)
      .in("id", removed)
      .eq("savings_goal_id", goalId);
    if (error) throw new Error(error.message);
  }
  if (assetIds.length > 0) {
    const { error } = await supabase
      .from("assets")
      .update({ savings_goal_id: goalId } as never)
      .in("id", assetIds)
      .eq("kind", "savings");
    if (error) throw new Error(error.message);
  }
}

export async function updateSavingsGoal(
  id: string,
  payload: Updatable<"savings_goals">
): Promise<void> {
  const { error } = await supabase
    .from("savings_goals")
    .update({ ...payload, updated_at: new Date().toISOString() } as never)
    .eq("id", id);
  if (error) throw new Error(error.message);
}

export async function deleteSavingsGoal(id: string): Promise<void> {
  const { error } = await supabase.from("savings_goals").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

export { queryKeys as savingsGoalQueryKeys };
