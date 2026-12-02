import { describe, it, expect } from "vitest";
import { crc32, createZip } from "./zip";

describe("crc32", () => {
  it("표준 검증값", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });
});

describe("createZip", () => {
  it("로컬 헤더·중앙 디렉터리·끝 레코드를 올바르게 쓴다", () => {
    const zip = createZip([
      { name: "지출.csv", content: "a,b" },
      { name: "수입.csv", content: "" },
    ]);
    const view = new DataView(zip.buffer);
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    expect(view.getUint16(6, true) & 0x0800).toBe(0x0800); // UTF-8 파일 이름

    const end = zip.length - 22;
    expect(view.getUint32(end, true)).toBe(0x06054b50);
    expect(view.getUint16(end + 10, true)).toBe(2);
    const centralOffset = view.getUint32(end + 16, true);
    expect(view.getUint32(centralOffset, true)).toBe(0x02014b50);

    const nameLen = view.getUint16(26, true);
    const name = new TextDecoder().decode(zip.slice(30, 30 + nameLen));
    expect(name).toBe("지출.csv");
    expect(new TextDecoder().decode(zip.slice(30 + nameLen, 30 + nameLen + 3))).toBe("a,b");
  });
});
