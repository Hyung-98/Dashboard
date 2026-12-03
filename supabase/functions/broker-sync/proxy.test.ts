import { describe, expect, it } from "vitest";
import { parseProxyUrl } from "./proxy";

describe("parseProxyUrl", () => {
  it("비어 있으면 프록시를 쓰지 않는다", () => {
    expect(parseProxyUrl(undefined)).toBeNull();
    expect(parseProxyUrl("  ")).toBeNull();
  });

  it("Fixie 형식 주소에서 사용자 정보를 basicAuth로 떼어 낸다", () => {
    expect(parseProxyUrl("http://fixie:p%40ss@criterium.usefixie.com:80")).toEqual({
      url: "http://criterium.usefixie.com", // 기본 포트 80은 URL이 생략한다
      basicAuth: { username: "fixie", password: "p@ss" },
    });
  });

  it("사용자 정보가 없으면 주소만 쓴다", () => {
    expect(parseProxyUrl("http://proxy.example.com:8080")).toEqual({ url: "http://proxy.example.com:8080" });
  });

  it("형식이 틀리거나 http(s)가 아니면 null", () => {
    expect(parseProxyUrl("not a url")).toBeNull();
    expect(parseProxyUrl("socks5://u:p@host:1080")).toBeNull();
  });
});
