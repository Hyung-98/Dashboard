import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({
  assets: [] as Array<{ id: string; name: string; kind: string; pay_account_id?: string | null }>,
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
  useCreateAsset: h.mutation,
  useSavingsGoals: () => ({ data: [] }),
  useUpdateAsset: h.mutation,
}));

import { ExpenseForm } from "./ExpenseForm";
import { IncomeForm } from "./IncomeForm";
import { AssetForm } from "./AssetForm";
import type { AssetWithCategory } from "@/types/domain";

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

describe("카드의 결제 계좌", () => {
  const account = {
    id: "a",
    name: "월급통장",
    kind: "account",
    amount: 1000,
    updated_at: "2026-12-01",
    category_id: null,
    user_id: "u",
    pay_account_id: null,
    billing_day: null,
    cycle_end_day: null,
    cycle_end_month_offset: null,
    categories: null,
  } as AssetWithCategory;

  it("카드가 결제 계좌로 쓰는 계좌는 종류를 바꿀 수 없다", () => {
    h.assets = [account, { id: "c", name: "신용카드", kind: "card", pay_account_id: "a" }];
    render(<AssetForm initialData={account} currentBalance={1000} />);
    expect(screen.getByText(/신용카드 카드의 결제 계좌라서 종류를 바꿀 수 없어요/)).toBeInTheDocument();
  });

  it("연결된 카드가 없으면 안내가 없다", () => {
    h.assets = [account];
    render(<AssetForm initialData={account} currentBalance={1000} />);
    expect(screen.queryByText(/종류를 바꿀 수 없어요/)).toBeNull();
  });
});

describe("저축 계좌", () => {
  it("저축 계좌만 있으면 지출에는 결제 수단 칸이 없고, 수입에는 입금 계좌로 고를 수 있다", () => {
    h.assets = [{ id: "s", name: "여행적금", kind: "savings" }];
    const { unmount } = render(<ExpenseForm />);
    expect(screen.queryByText("결제 수단")).toBeNull();
    unmount();
    render(<IncomeForm />);
    expect(screen.getByText("입금 계좌")).toBeInTheDocument();
  });
});
