import { describe, expect, it } from "vitest";
import { periodPhrase, shortDate, signedWon, toneClass, won } from "./format";

describe("format", () => {
  it("won / signedWon", () => {
    expect(won(1234567)).toBe("1,234,567원");
    expect(signedWon(1000)).toBe("+1,000원");
    expect(signedWon(-1000)).toBe("−1,000원");
    expect(signedWon(0)).toBe("0원");
  });
  it("toneClass: 플러스=빨강, 마이너스=파랑", () => {
    expect(toneClass(1)).toBe("is-plus");
    expect(toneClass(-1)).toBe("is-minus");
    expect(toneClass(0)).toBeUndefined();
  });
  it("shortDate / periodPhrase", () => {
    const now = new Date(2026, 11, 2);
    expect(shortDate("2026-12-01", now)).toBe("12월 1일");
    expect(shortDate("2025-12-01", now)).toBe("2025년 12월 1일");
    expect(periodPhrase(null, null)).toBe("전체 기간");
  });
});
