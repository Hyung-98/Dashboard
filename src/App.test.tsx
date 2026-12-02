import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";

vi.mock("@/lib/supabase", () => ({ supabase: { auth: { signOut: vi.fn() } } }));
vi.mock("@/hooks/useAuthUser", () => ({ useAuthUser: () => null }));
vi.mock("@/contexts/ThemeContext", () => ({ useTheme: () => ({ theme: "light", toggleTheme: vi.fn() }) }));
vi.mock("@/api/hooks", () => ({
  useCategories: () => ({ data: [{ id: "c" }], isSuccess: true }),
  useSeedDefaultCategories: () => ({ mutate: vi.fn(), isPending: false }),
}));

function Here({ name }: { name: string }) {
  const location = useLocation();
  const state = location.state as { scrollTo?: string } | null;
  return (
    <h1>
      {name}
      {location.search}
      {state?.scrollTo ? `#${state.scrollTo}` : ""}
    </h1>
  );
}

vi.mock("@/pages/Dashboard", () => ({ Dashboard: () => <Here name="대시보드" /> }));
vi.mock("@/pages/Expenses", () => ({ Expenses: () => <Here name="지출" /> }));
vi.mock("@/pages/Budgets", () => ({ Budgets: () => <Here name="예산" /> }));
vi.mock("@/pages/Assets", () => ({ Assets: () => <Here name="자산" /> }));
vi.mock("@/pages/Transfers", () => ({ Transfers: () => <Here name="이체" /> }));
vi.mock("@/pages/Incomes", () => ({ Incomes: () => <Here name="수입" /> }));
vi.mock("@/pages/SavingsGoals", () => ({ SavingsGoals: () => <Here name="저축 목표" /> }));
vi.mock("@/pages/Report", () => ({ Report: () => <Here name="리포트" /> }));
vi.mock("@/pages/Settings", () => ({ Settings: () => <Here name="설정" /> }));

const { default: App } = await import("./App");

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>
  );
}

describe("사이드바와 주소", () => {
  it("메뉴를 질문 단위로 묶어 보여 준다", () => {
    renderAt("/");
    const nav = screen.getByRole("navigation", { name: "메인 메뉴" });
    const groups: Record<string, string[]> = {
      한눈에: ["대시보드", "리포트"],
      기록: ["지출", "수입", "이체"],
      계획: ["예산", "저축 목표"],
      자산: ["자산"],
    };
    for (const [title, items] of Object.entries(groups)) {
      const list = within(nav).getByRole("list", { name: title });
      expect(within(list).getAllByRole("link").map((a) => a.textContent)).toEqual(items);
    }
    expect(within(nav).getByRole("link", { name: "설정" })).toBeInTheDocument();
    expect(within(nav).queryByRole("link", { name: "주식" })).toBeNull();
    expect(within(nav).queryByRole("link", { name: "카테고리" })).toBeNull();
  });

  it("예전 주식 주소는 자산의 투자 탭을 연다", () => {
    renderAt("/stocks");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("자산?tab=invest");
  });

  it("예전 카테고리 주소는 설정의 카테고리 섹션을 연다", () => {
    renderAt("/categories");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("설정#categories");
  });

  it("이체 화면이 있다", () => {
    renderAt("/transfers");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("이체");
  });
});
