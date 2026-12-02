import { describe, it, expect, vi, beforeEach } from "vitest";
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

vi.stubEnv("VITE_CAPTCHA_ENABLED", "true");
vi.stubEnv("VITE_CAPTCHA_SITE_KEY", "test-site-key");

const signInWithPassword = vi.fn();

vi.mock("@/lib/supabase", () => ({
  supabase: { auth: { signInWithPassword: (...args: unknown[]) => signInWithPassword(...args) } },
  getAuthRedirectError: () => null,
  clearAuthRedirectError: () => {},
}));

// Turnstile 대역: 마운트·reset 때마다 새 토큰을 발급한다 (실제 위젯과 같은 동작).
let issued = 0;
vi.mock("@marsidev/react-turnstile", () => ({
  Turnstile: forwardRef<{ reset: () => void }, { onSuccess: (token: string) => void }>(function Turnstile(
    { onSuccess },
    ref
  ) {
    const cb = useRef(onSuccess);
    cb.current = onSuccess;
    useImperativeHandle(ref, () => ({ reset: () => cb.current(`token-${++issued}`) }));
    useEffect(() => cb.current(`token-${++issued}`), []);
    return null;
  }),
}));

const { Login } = await import("./Login");

describe("Login CAPTCHA", () => {
  beforeEach(() => {
    issued = 0;
    signInWithPassword.mockReset();
  });

  it("로그인 실패 후 다시 시도하면 새 CAPTCHA 토큰으로 요청한다", async () => {
    signInWithPassword.mockResolvedValue({ error: new Error("Invalid login credentials") });
    render(<Login />);

    fireEvent.change(screen.getByLabelText(/이메일/), { target: { value: "user@example.com" } });
    fireEvent.change(screen.getByLabelText(/^비밀번호/), { target: { value: "wrong-pw" } });

    fireEvent.click(screen.getByRole("button", { name: "로그인" }));
    await waitFor(() => expect(signInWithPassword).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole("button", { name: "로그인" })).not.toBeDisabled());

    fireEvent.click(screen.getByRole("button", { name: "로그인" }));
    await waitFor(() => expect(signInWithPassword).toHaveBeenCalledTimes(2));

    expect(screen.queryByText("보안 검증을 완료해 주세요.")).not.toBeInTheDocument();
    const first = signInWithPassword.mock.calls[0]?.[0]?.options?.captchaToken;
    const second = signInWithPassword.mock.calls[1]?.[0]?.options?.captchaToken;
    expect(first).toBeTruthy();
    expect(second).toBeTruthy();
    expect(second).not.toBe(first);
  });
});
