import { describe, it, expect } from "vitest";
import { nextOccurrence, firstOccurrenceAfter, resolveNextOccurrence, todayInSeoul } from "./recurrence";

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

describe("firstOccurrenceAfter", () => {
  it("원본 기준 격자에서 after 다음 날짜", () => {
    expect(firstOccurrenceAfter("2027-01-31", "monthly", 1, "2027-03-15")).toBe("2027-03-31");
    expect(firstOccurrenceAfter("2027-01-31", "monthly", 1, "2027-03-31")).toBe("2027-04-30");
    expect(firstOccurrenceAfter("2026-12-02", "weekly", 1, "2026-12-02")).toBe("2026-12-09");
  });
});

describe("resolveNextOccurrence", () => {
  const prev = {
    occurred_at: "2026-01-15",
    recurrence_frequency: "monthly" as const,
    recurrence_interval: 1,
    next_occurrence: "2026-12-15",
  };

  it("새 항목은 원본 다음 첫 발생일", () => {
    expect(resolveNextOccurrence({ ...prev }, null, "2026-12-02")).toBe("2026-02-15");
  });

  it("수정에서 일정이 그대로면 기존 값을 유지 (이미 만든 항목 재생성 방지)", () => {
    expect(resolveNextOccurrence({ ...prev }, prev, "2026-12-02")).toBe("2026-12-15");
  });

  it("수정에서 일정이 바뀌면 오늘 이후 첫 발생일", () => {
    expect(
      resolveNextOccurrence({ ...prev, recurrence_frequency: "weekly" }, prev, "2026-12-02")
    ).toBe("2026-12-03");
    expect(resolveNextOccurrence({ ...prev, occurred_at: "2026-01-20" }, prev, "2026-12-02")).toBe("2026-12-20");
  });

  it("반복이 아니던 항목에 반복을 켜면 새 항목처럼 원본 다음 날짜부터", () => {
    const plain = { ...prev, recurrence_frequency: null, next_occurrence: null };
    expect(resolveNextOccurrence({ ...prev }, plain, "2026-12-02")).toBe("2026-02-15");
  });

  it("반복을 끄면 null", () => {
    expect(resolveNextOccurrence({ ...prev, recurrence_frequency: null }, prev, "2026-12-02")).toBeNull();
  });
});

describe("todayInSeoul", () => {
  it("UTC 15시 이후는 한국 날짜로 다음 날", () => {
    expect(todayInSeoul(new Date("2026-12-02T15:30:00Z"))).toBe("2026-12-03");
    expect(todayInSeoul(new Date("2026-12-02T14:30:00Z"))).toBe("2026-12-02");
  });
});
