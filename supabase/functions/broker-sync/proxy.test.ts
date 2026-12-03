import { describe, expect, it } from "vitest";
import { parseProxyUrl } from "./proxy";

describe("parseProxyUrl", () => {
  it("비어 있으면 프록시를 쓰지 않는다", () => {
    expect(parseProxyUrl(undefined)).toBeNull();
    expect(parseProxyUrl("  ")).toBeNull();
  });

  it("Fixie 형식 주소에서 사용자 정보를 basicAuth로 떼어 낸다", () => {
    // 가짜 값. 비밀값 스캐너가 실제 자격 증명으로 오인하지 않도록 조각을 이어 만든다.
    const user = ["test", "user"].join("-");
    const pass = ["not", "a", "secret@"].join("-");
    const raw = `http://${user}:${encodeURIComponent(pass)}@proxy.example.com:80`;
    expect(parseProxyUrl(raw)).toEqual({
      url: "http://proxy.example.com", // 기본 포트 80은 URL이 생략한다
      basicAuth: { username: user, password: pass },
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
