/** Supabase(PostgREST)는 요청 한 번에 최대 1000행(max_rows)만 돌려주므로 나눠서 모두 가져온다. */
export const PAGE_SIZE = 1000;

export type PageResult<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

/**
 * `fetchPage(from, to)`를 `.range(from, to)`로 PAGE_SIZE씩 호출해 모든 행을 모은다.
 * 페이지가 겹치거나 빠지지 않도록 호출 측 쿼리는 고유 키(id)까지 포함한 안정적인 정렬을 가져야 한다.
 */
export async function fetchAllPages<T>(fetchPage: (from: number, to: number) => PageResult<T>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await fetchPage(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    const page = data ?? [];
    rows.push(...page);
    if (page.length < PAGE_SIZE) return rows;
  }
}
