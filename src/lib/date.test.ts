import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { monthStartKey, toLocalDateKey, weekStartKey } from "./date";

// UTC와 날짜가 갈리는 시간대(KST, UTC+9)에서 검사한다. CI는 UTC라 그대로는 버그가 드러나지 않는다.
const originalTZ = process.env.TZ;
beforeAll(() => {
  process.env.TZ = "Asia/Seoul";
});
afterAll(() => {
  process.env.TZ = originalTZ;
});
describe("toLocalDateKey", () => {
  it("UTC로 바꾸지 않고 현지 날짜를 돌려준다", () => {
    // 현지 1일 0시 — UTC로는 전날이다
    expect(toLocalDateKey(new Date(2026, 11, 1, 0, 0))).toBe("2026-12-01");
    // 현지 오전 8시 — KST에서는 UTC 날짜가 전날이다
    expect(toLocalDateKey(new Date(2026, 11, 2, 8, 0))).toBe("2026-12-02");
    expect(toLocalDateKey(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
  });
});

describe("monthStartKey", () => {
  it("현지 기준 이번 달 1일", () => {
    expect(monthStartKey(new Date(2026, 11, 2, 8, 0))).toBe("2026-12-01");
    expect(monthStartKey(new Date(2027, 0, 1, 0, 30))).toBe("2027-01-01");
  });
});

describe("weekStartKey", () => {
  it("월요일 날짜를 돌려준다", () => {
    expect(weekStartKey("2026-12-02")).toBe("2026-11-30"); // 수 → 월
    expect(weekStartKey("2026-11-30")).toBe("2026-11-30"); // 월
    expect(weekStartKey("2026-12-06")).toBe("2026-11-30"); // 일 → 지난 월
    expect(weekStartKey("2026-12-07T15:00:00+09:00")).toBe("2026-12-07");
  });
});
