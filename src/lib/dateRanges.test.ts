import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { lastMonthRange, lastYearRange } from "./dateRanges";

// UTC와 날짜가 갈리는 시간대(KST, UTC+9)에서 검사한다. CI는 UTC라 그대로는 버그가 드러나지 않는다.
const originalTZ = process.env.TZ;
beforeAll(() => {
  process.env.TZ = "Asia/Seoul";
});
afterAll(() => {
  process.env.TZ = originalTZ;
});

describe("lastMonthRange (리포트 기본 기간)", () => {
  it("KST 오전 9시 이전에도 오늘 날짜를 끝으로 잡는다", () => {
    // 2026-12-02 08:00 KST = 2026-12-01 23:00 UTC
    expect(lastMonthRange(new Date(2026, 11, 2, 8, 0))).toEqual({ from: "2026-11-02", to: "2026-12-02" });
  });

  it("현지 1일 0시도 전날로 밀리지 않는다", () => {
    expect(lastMonthRange(new Date(2027, 0, 1, 0, 0))).toEqual({ from: "2026-12-01", to: "2027-01-01" });
  });
});

describe("lastYearRange (예산 사용액 조회 기간)", () => {
  it("KST 오전 9시 이전에도 현지 날짜 기준", () => {
    expect(lastYearRange(new Date(2026, 11, 2, 8, 0))).toEqual({ from: "2025-12-02", to: "2026-12-02" });
  });

  it("현지 1일 0시도 전날로 밀리지 않는다", () => {
    expect(lastYearRange(new Date(2026, 2, 1, 0, 0))).toEqual({ from: "2025-03-01", to: "2026-03-01" });
  });
});
