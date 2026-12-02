import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * PostgREST처럼 요청 하나에 최대 1000행만 돌려주는 가짜 Supabase 쿼리 빌더.
 * 빌더에 호출된 메서드를 기록하고, `.range()`가 없으면 앞 1000행만 돌려준다.
 */
const MAX_ROWS = 1000;
const state = vi.hoisted(() => ({
  rows: [] as Array<{ id: string; amount: number }>,
  builders: [] as Array<{ table: string; calls: Array<[string, unknown[]]> }>,
}));

vi.mock("@/lib/supabase", () => {
  const from = (table: string) => {
    const record = { table, calls: [] as Array<[string, unknown[]]> };
    state.builders.push(record);
    let range: [number, number] | null = null;
    const builder: Record<string, unknown> = {};
    for (const m of ["select", "order", "gte", "lte", "eq", "ilike"]) {
      builder[m] = (...args: unknown[]) => {
        record.calls.push([m, args]);
        return builder;
      };
    }
    builder.range = (a: number, b: number) => {
      record.calls.push(["range", [a, b]]);
      range = [a, b];
      return builder;
    };
    builder.then = (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) => {
      const [a, b] = range ?? [0, Number.MAX_SAFE_INTEGER];
      const end = Math.min(b + 1, a + MAX_ROWS);
      return Promise.resolve({ data: state.rows.slice(a, end), error: null }).then(resolve, reject);
    };
    return builder;
  };
  return { supabase: { from }, getCurrentUserId: async () => "u1" };
});

const { fetchExpenses } = await import("./expenses");
const { fetchIncomes } = await import("./incomes");
const { DEFAULT_EXPENSE_FILTERS, DEFAULT_INCOME_FILTERS } = await import("@/types/filters");

const TOTAL = 2503;

beforeEach(() => {
  state.rows = Array.from({ length: TOTAL }, (_, i) => ({ id: `r${i}`, amount: 1 }));
  state.builders = [];
});

describe.each([
  ["fetchExpenses", "expenses", () => fetchExpenses({ ...DEFAULT_EXPENSE_FILTERS, categoryId: "c1" })],
  ["fetchIncomes", "incomes", () => fetchIncomes({ ...DEFAULT_INCOME_FILTERS, categoryId: "c1" })],
] as const)("%s", (_name, table, run) => {
  it("백엔드에 1000행이 넘게 있으면 모두 돌려준다", async () => {
    const rows = await run();
    expect(rows).toHaveLength(TOTAL);
    expect(new Set(rows.map((r) => r.id)).size).toBe(TOTAL);
    expect(rows.reduce((s, r) => s + r.amount, 0)).toBe(TOTAL);
  });

  it("페이지마다 같은 필터와 안정적인 정렬(occurred_at, id)로 range를 요청한다", async () => {
    await run();
    expect(state.builders).toHaveLength(3);
    for (const b of state.builders) {
      expect(b.table).toBe(table);
      const orders = b.calls.filter(([m]) => m === "order").map(([, args]) => args[0]);
      expect(orders).toEqual(["occurred_at", "id"]);
      expect(b.calls).toContainEqual(["eq", ["category_id", "c1"]]);
    }
    expect(state.builders.map((b) => b.calls.find(([m]) => m === "range")?.[1])).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ]);
  });
});
