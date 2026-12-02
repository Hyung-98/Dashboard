import { describe, it, expect } from "vitest";
import { parseKisTokenExpiry } from "./expiry";

describe("parseKisTokenExpiry", () => {
  const now = Date.parse("2026-12-02T05:43:51Z");

  it("KIS 만료 시각(KST, 시간대 표기 없음)을 한국시간으로 해석한다", () => {
    // KST 2026-12-03 12:40:50 = UTC 2026-12-03 03:40:50
    expect(parseKisTokenExpiry("2026-12-03 12:40:50", now)).toBe(Date.parse("2026-12-03T03:40:50Z"));
  });

  it("값이 없거나 형식이 다르면 지금부터 23시간 뒤로 본다", () => {
    const fallback = now + 23 * 60 * 60 * 1000;
    expect(parseKisTokenExpiry(undefined, now)).toBe(fallback);
    expect(parseKisTokenExpiry("", now)).toBe(fallback);
    expect(parseKisTokenExpiry("not-a-date", now)).toBe(fallback);
  });
});
