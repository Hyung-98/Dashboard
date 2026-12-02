import { describe, it, expect } from "vitest";
import { fetchAllPages, PAGE_SIZE } from "./pagination";

describe("fetchAllPages", () => {
  it("1000행 제한을 넘으면 범위를 옮겨 가며 모두 가져온다", async () => {
    const total = PAGE_SIZE * 2 + 5;
    const calls: Array<[number, number]> = [];
    const rows = await fetchAllPages((from, to) => {
      calls.push([from, to]);
      const data = Array.from({ length: Math.max(0, Math.min(to, total - 1) - from + 1) }, (_, i) => from + i);
      return Promise.resolve({ data, error: null });
    });
    expect(rows).toHaveLength(total);
    expect(rows[total - 1]).toBe(total - 1);
    expect(calls).toEqual([
      [0, PAGE_SIZE - 1],
      [PAGE_SIZE, PAGE_SIZE * 2 - 1],
      [PAGE_SIZE * 2, PAGE_SIZE * 3 - 1],
    ]);
  });

  it("정확히 PAGE_SIZE의 배수면 빈 페이지를 받고 멈춘다", async () => {
    let calls = 0;
    const rows = await fetchAllPages((from) => {
      calls++;
      return Promise.resolve({ data: from < PAGE_SIZE ? Array(PAGE_SIZE).fill(1) : [], error: null });
    });
    expect(rows).toHaveLength(PAGE_SIZE);
    expect(calls).toBe(2);
  });

  it("오류가 나면 던진다", async () => {
    await expect(fetchAllPages(() => Promise.resolve({ data: null, error: { message: "boom" } }))).rejects.toThrow(
      "boom"
    );
  });
});
