import { supabase, getCurrentUserId } from "@/lib/supabase";
import { queryKeys } from "./queryKeys";
import type { Category } from "@/types/domain";
import type { CategoryType } from "@/types/database";
import type { Insertable, Updatable } from "@/types/database";

const DEFAULT_CATEGORIES: { name: string; type: CategoryType }[] = [
  { name: "식비", type: "expense" },
  { name: "교통", type: "expense" },
  { name: "주거/통신", type: "expense" },
  { name: "쇼핑", type: "expense" },
  { name: "문화/여가", type: "expense" },
  { name: "의료/건강", type: "expense" },
  { name: "교육", type: "expense" },
  { name: "기타 지출", type: "expense" },
  { name: "예금", type: "asset" },
  { name: "적금", type: "asset" },
  { name: "주식/펀드", type: "asset" },
  { name: "현금", type: "asset" },
  { name: "기타 자산", type: "asset" },
  { name: "급여", type: "income" },
  { name: "부수입", type: "income" },
  { name: "기타 수입", type: "income" },
];

export async function fetchCategories(): Promise<Category[]> {
  const { data, error } = await supabase.from("categories").select("*").order("name");
  if (error) throw new Error(error.message);
  return (data ?? []) as Category[];
}

/** 현재 사용자에게 없는 기본 카테고리(name+type)만 추가한다. 카테고리는 사용자별이며 user_id는 DB 기본값(auth.uid())으로 채워진다. */
export async function seedDefaultCategories(): Promise<void> {
  await getCurrentUserId(); // ensure logged in
  const { data: existing } = await supabase.from("categories").select("name, type");
  const rows = (existing ?? []) as { name: string; type: string }[];
  const existingSet = new Set(rows.map((r) => `${r.name}:${r.type}`));
  const toInsert = DEFAULT_CATEGORIES.filter(({ name, type }) => !existingSet.has(`${name}:${type}`));
  if (toInsert.length === 0) return;
  const { error } = await supabase.from("categories").insert(toInsert as never);
  if (error) throw new Error(error.message);
}

/** 현재 사용자의 카테고리를 만든다. 같은 사용자 안에서 name+type이 중복되면 DB unique 제약으로 실패한다. */
export async function createCategory(payload: Omit<Insertable<"categories">, "id" | "user_id">): Promise<void> {
  await getCurrentUserId(); // ensure logged in
  const { error } = await supabase.from("categories").insert(payload as never);
  if (error) throw new Error(error.message);
}

export async function updateCategory(id: string, payload: Updatable<"categories">): Promise<void> {
  const { error } = await supabase
    .from("categories")
    .update(payload as never)
    .eq("id", id);
  if (error) throw new Error(error.message);
}

export async function deleteCategory(id: string): Promise<void> {
  const { error } = await supabase.from("categories").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

export { queryKeys as categoryQueryKeys };
