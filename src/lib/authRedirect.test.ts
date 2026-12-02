import { describe, it, expect } from "vitest";
import { parseAuthRedirectError } from "./authRedirect";

describe("parseAuthRedirectError", () => {
  it("만료·재사용된 링크는 다시 요청하라는 안내를 돌려준다", () => {
    const msg = parseAuthRedirectError(
      "#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired"
    );
    expect(msg).toContain("만료되었거나 이미 사용");
  });

  it("HashRouter 경로 형태(#/error=...)도 처리한다", () => {
    expect(parseAuthRedirectError("#/error=access_denied&error_code=otp_expired")).toContain("만료");
  });

  it("다른 오류는 설명을 포함한다", () => {
    expect(parseAuthRedirectError("#error=server_error&error_description=Something+failed")).toContain(
      "Something failed"
    );
  });

  it("정상 토큰이나 일반 경로는 null", () => {
    expect(parseAuthRedirectError("#access_token=abc&type=recovery")).toBeNull();
    expect(parseAuthRedirectError("#/stocks")).toBeNull();
    expect(parseAuthRedirectError("")).toBeNull();
  });
});
