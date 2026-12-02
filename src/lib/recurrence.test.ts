import { describe, it, expect } from "vitest";
import { nextOccurrence } from "./recurrence";

describe("nextOccurrence", () => {
  it("매월: 월말 날짜는 다음 달 말일로 맞춘다 (1/31 → 2/28)", () => {
    expect(nextOccurrence("2027-01-31", "monthly", 1)).toBe("2027-02-28");
    expect(nextOccurrence("2028-01-31", "monthly", 1)).toBe("2028-02-29"); // 윤년
    expect(nextOccurrence("2027-03-31", "monthly", 1)).toBe("2027-04-30");
  });

  it("매월: 일반 날짜와 간격", () => {
    expect(nextOccurrence("2026-12-15", "monthly", 1)).toBe("2027-01-15");
    expect(nextOccurrence("2026-11-30", "monthly", 3)).toBe("2027-02-28");
  });

  it("매주: 7일 × 간격", () => {
    expect(nextOccurrence("2026-12-28", "weekly", 1)).toBe("2027-01-04");
    expect(nextOccurrence("2026-12-02", "weekly", 2)).toBe("2026-12-16");
  });

  it("반복 없음이면 null", () => {
    expect(nextOccurrence("2026-12-02", null, 1)).toBeNull();
    expect(nextOccurrence("", "monthly", 1)).toBeNull();
  });
});
