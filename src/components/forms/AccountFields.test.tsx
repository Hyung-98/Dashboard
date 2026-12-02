import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({
  assets: [] as Array<{ id: string; name: string; kind: string }>,
  mutation: () => ({ mutateAsync: () => Promise.resolve(), isPending: false, error: null }),
}));

vi.mock("@/api/hooks", () => ({
  useAssets: () => ({ data: h.assets }),
  useCategories: () => ({ data: [] }),
  useBudgets: () => ({ data: [] }),
  useCreateExpense: h.mutation,
  useUpdateExpense: h.mutation,
  useCreateIncome: h.mutation,
  useUpdateIncome: h.mutation,
}));

import { ExpenseForm } from "./ExpenseForm";
import { IncomeForm } from "./IncomeForm";

describe("계좌 기능을 쓰지 않는 사용자의 폼", () => {
  beforeEach(() => {
    h.assets = [];
  });

  it("계좌·카드가 없으면 결제 수단·입금 계좌 칸이 없다", () => {
    h.assets = [{ id: "m", name: "보증금", kind: "manual" }];
    const { unmount } = render(<ExpenseForm />);
    expect(screen.queryByText("결제 수단")).toBeNull();
    unmount();
    render(<IncomeForm />);
    expect(screen.queryByText("입금 계좌")).toBeNull();
  });

  it("계좌가 있으면 칸이 보인다", () => {
    h.assets = [{ id: "a", name: "월급통장", kind: "account" }];
    const { unmount } = render(<ExpenseForm />);
    expect(screen.getByText("결제 수단")).toBeInTheDocument();
    unmount();
    render(<IncomeForm />);
    expect(screen.getByText("입금 계좌")).toBeInTheDocument();
  });

  it("카드만 있으면 지출에만 보인다", () => {
    h.assets = [{ id: "c", name: "신용카드", kind: "card" }];
    const { unmount } = render(<ExpenseForm />);
    expect(screen.getByText("결제 수단")).toBeInTheDocument();
    unmount();
    render(<IncomeForm />);
    expect(screen.queryByText("입금 계좌")).toBeNull();
  });
});
