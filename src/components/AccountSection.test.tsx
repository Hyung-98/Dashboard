import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

const updateUser = vi.fn();
let currentUser: Record<string, unknown> | null = null;

vi.mock("@/hooks/useAuthUser", () => ({ useAuthUser: () => currentUser }));
vi.mock("@/lib/supabase", () => ({
  supabase: { auth: { updateUser: (...args: unknown[]) => updateUser(...args) } },
}));

const { AccountSection } = await import("./AccountSection");

describe("AccountSection", () => {
  beforeEach(() => {
    updateUser.mockReset();
    updateUser.mockResolvedValue({ error: null });
  });

  it("체험(익명) 사용자는 이메일을 연결해 정식 계정으로 전환할 수 있다", async () => {
    currentUser = { id: "u1", is_anonymous: true, email: null };
    render(<AccountSection />);

    expect(screen.getByText(/체험 계정/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("이메일"), { target: { value: " User@Example.com " } });
    fireEvent.click(screen.getByRole("button", { name: "인증 메일 보내기" }));

    await waitFor(() => expect(updateUser).toHaveBeenCalledTimes(1));
    expect(updateUser).toHaveBeenCalledWith(
      { email: "user@example.com" },
      { emailRedirectTo: window.location.origin }
    );
    expect(await screen.findByRole("status")).toHaveTextContent("user@example.com");
  });

  it("인증 대기 중이면 보낸 주소를 안내한다", () => {
    currentUser = { id: "u1", is_anonymous: true, email: null, new_email: "wait@example.com" };
    render(<AccountSection />);
    expect(screen.getByText(/wait@example.com/)).toBeInTheDocument();
  });

  it("정식 사용자는 비밀번호를 설정·변경할 수 있고 강도 규칙을 적용한다", async () => {
    currentUser = { id: "u2", is_anonymous: false, email: "me@example.com" };
    render(<AccountSection />);

    expect(screen.getByText("me@example.com")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("새 비밀번호"), { target: { value: "short" } });
    fireEvent.change(screen.getByLabelText("비밀번호 확인"), { target: { value: "short" } });
    fireEvent.click(screen.getByRole("button", { name: "비밀번호 저장" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(updateUser).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("새 비밀번호"), { target: { value: "Strong#123" } });
    fireEvent.change(screen.getByLabelText("비밀번호 확인"), { target: { value: "Strong#123" } });
    fireEvent.click(screen.getByRole("button", { name: "비밀번호 저장" }));
    await waitFor(() => expect(updateUser).toHaveBeenCalledWith({ password: "Strong#123" }));
    expect(await screen.findByRole("status")).toHaveTextContent("비밀번호가 저장되었습니다");
  });
});
