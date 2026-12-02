import { describe, expect, it } from "vitest";
import { billingDateInMonth, cyclePeriodFor, isValidCardCycle, monthDayLabel, nextBillingDate } from "./cardCycle";

describe("billingDateInMonth", () => {
  it("그 달에 없는 결제일은 말일", () => {
    expect(billingDateInMonth("2026-02-01", 31)).toBe("2026-02-28");
    expect(billingDateInMonth("2028-02-10", 30)).toBe("2028-02-29");
    expect(billingDateInMonth("2026-04-01", 31)).toBe("2026-04-30");
    expect(billingDateInMonth("2026-12-01", 14)).toBe("2026-12-14");
  });
});

describe("cyclePeriodFor", () => {
  it("기본값: 전월 1일 ~ 말일", () => {
    expect(cyclePeriodFor("2026-12-14", { cycleEndDay: 0, cycleEndMonthOffset: 1 })).toEqual({
      start: "2026-11-01",
      end: "2026-11-30",
    });
  });

  it("1월 결제는 전년 12월 이용분", () => {
    expect(cyclePeriodFor("2027-01-14", { cycleEndDay: 0, cycleEndMonthOffset: 1 })).toEqual({
      start: "2026-12-01",
      end: "2026-12-31",
    });
  });

  it("3월 결제, 전월 말일 종료는 2월 말일", () => {
    expect(cyclePeriodFor("2026-03-14", { cycleEndDay: 0, cycleEndMonthOffset: 1 })).toEqual({
      start: "2026-02-01",
      end: "2026-02-28",
    });
  });

  it("종료일이 그 달에 없으면 말일, 시작일은 직전 종료일 다음 날", () => {
    // 3월 결제, 전월 30일 종료 → 2월 28일 종료, 1월 30일 다음 날부터
    expect(cyclePeriodFor("2026-03-14", { cycleEndDay: 30, cycleEndMonthOffset: 1 })).toEqual({
      start: "2026-01-31",
      end: "2026-02-28",
    });
    // 4월 결제, 전월 30일 종료 → 2월 28일 다음 날부터
    expect(cyclePeriodFor("2026-04-14", { cycleEndDay: 30, cycleEndMonthOffset: 1 })).toEqual({
      start: "2026-03-01",
      end: "2026-03-30",
    });
  });

  it("전월 17일 종료: 전전월 18일 ~ 전월 17일", () => {
    expect(cyclePeriodFor("2026-12-01", { cycleEndDay: 17, cycleEndMonthOffset: 1 })).toEqual({
      start: "2026-10-18",
      end: "2026-11-17",
    });
  });

  it("같은 달 종료", () => {
    expect(cyclePeriodFor("2026-12-25", { cycleEndDay: 10, cycleEndMonthOffset: 0 })).toEqual({
      start: "2026-11-11",
      end: "2026-12-10",
    });
  });
});

describe("nextBillingDate", () => {
  it("오늘이 결제일이면 오늘", () => {
    expect(nextBillingDate("2026-12-14", 14)).toBe("2026-12-14");
  });
  it("지났으면 다음 달", () => {
    expect(nextBillingDate("2026-12-15", 14)).toBe("2027-01-14");
  });
  it("31일 결제일은 짧은 달의 말일", () => {
    expect(nextBillingDate("2026-02-10", 31)).toBe("2026-02-28");
    expect(nextBillingDate("2026-03-31", 31)).toBe("2026-03-31");
    expect(nextBillingDate("2026-04-01", 31)).toBe("2026-04-30");
  });
});

describe("isValidCardCycle", () => {
  it("같은 달 종료는 결제일보다 앞이어야 한다", () => {
    expect(isValidCardCycle({ billingDay: 14, cycleEndDay: 0, cycleEndMonthOffset: 0 })).toBe(false);
    expect(isValidCardCycle({ billingDay: 14, cycleEndDay: 14, cycleEndMonthOffset: 0 })).toBe(false);
    expect(isValidCardCycle({ billingDay: 14, cycleEndDay: 13, cycleEndMonthOffset: 0 })).toBe(true);
    expect(isValidCardCycle({ billingDay: 14, cycleEndDay: 0, cycleEndMonthOffset: 1 })).toBe(true);
  });
  it("범위 밖은 거부", () => {
    expect(isValidCardCycle({ billingDay: 0, cycleEndDay: 0, cycleEndMonthOffset: 1 })).toBe(false);
    expect(isValidCardCycle({ billingDay: 32, cycleEndDay: 0, cycleEndMonthOffset: 1 })).toBe(false);
    expect(isValidCardCycle({ billingDay: 14, cycleEndDay: 0, cycleEndMonthOffset: 3 })).toBe(false);
  });
});

describe("monthDayLabel", () => {
  it("월·일", () => {
    expect(monthDayLabel("2026-12-04")).toBe("12월 4일");
  });
});
