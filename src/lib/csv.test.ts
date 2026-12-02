import { describe, it, expect } from "vitest";
import { escapeCsvCell, toCsv } from "./csv";

describe("escapeCsvCell", () => {
  it("쉼표·따옴표·줄바꿈이 있으면 따옴표로 감싼다", () => {
    expect(escapeCsvCell("a,b")).toBe('"a,b"');
    expect(escapeCsvCell('say "hi"')).toBe('"say ""hi"""');
    expect(escapeCsvCell("line1\nline2")).toBe('"line1\nline2"');
  });

  it("수식으로 실행될 수 있는 문자열 앞에 '를 붙인다", () => {
    expect(escapeCsvCell("=HYPERLINK(\"x\")")).toBe("\"'=HYPERLINK(\"\"x\"\")\"");
    expect(escapeCsvCell("+1")).toBe("'+1");
    expect(escapeCsvCell("-1")).toBe("'-1");
    expect(escapeCsvCell("@SUM(A1)")).toBe("'@SUM(A1)");
  });

  it("숫자는 음수여도 그대로 둔다", () => {
    expect(escapeCsvCell(-1500)).toBe("-1500");
    expect(escapeCsvCell(0)).toBe("0");
  });

  it("null·undefined는 빈 칸", () => {
    expect(escapeCsvCell(null)).toBe("");
    expect(escapeCsvCell(undefined)).toBe("");
  });
});

describe("toCsv", () => {
  it("BOM과 CRLF로 행을 잇는다", () => {
    expect(toCsv(["날짜", "금액"], [["2026-12-02", 1000]])).toBe("﻿날짜,금액\r\n2026-12-02,1000");
  });
});
