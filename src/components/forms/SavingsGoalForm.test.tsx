import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const h = vi.hoisted(() => ({
  assets: { data: undefined as unknown, isSuccess: false },
  link: vi.fn(() => Promise.resolve()),
  update: vi.fn(() => Promise.resolve()),
}));

vi.mock("@/api/hooks", () => ({
  useAssets: () => ({ data: h.assets.data, isSuccess: h.assets.isSuccess }),
  useSavingsGoals: () => ({ data: [] }),
  useCreateSavingsGoal: () => ({ mutateAsync: vi.fn(() => Promise.resolve("new")), isPending: false, error: null }),
  useUpdateSavingsGoal: () => ({ mutateAsync: h.update, isPending: false, error: null }),
  useLinkSavingsAccounts: () => ({ mutateAsync: h.link, isPending: false, error: null }),
}));

import { SavingsGoalForm } from "./SavingsGoalForm";

const goal = {
  id: "g",
  user_id: "u",
  name: "여행",
  target_amount: 3000000,
  current_amount: 0,
  target_date: null,
  created_at: "",
  updated_at: "",
};
const linkedAccount = { id: "s", name: "여행적금", kind: "savings", amount: 0, savings_goal_id: "g" };

describe("SavingsGoalForm 저축 계좌 연결", () => {
  beforeEach(() => {
    h.link.mockClear();
    h.update.mockClear();
  });

  it("자산을 불러오기 전에 저장해도 연결을 건드리지 않는다", async () => {
    h.assets = { data: undefined, isSuccess: false };
    render(<SavingsGoalForm initialData={goal} />);
    fireEvent.click(screen.getByRole("button", { name: "수정" }));
    await waitFor(() => expect(h.update).toHaveBeenCalledTimes(1));
    expect(h.link).not.toHaveBeenCalled();
  });

  it("폼을 연 뒤 자산이 들어오면 기존 연결을 그대로 보여 주고, 저장해도 유지한다", async () => {
    h.assets = { data: undefined, isSuccess: false };
    const { rerender } = render(<SavingsGoalForm initialData={goal} />);
    h.assets = { data: [linkedAccount], isSuccess: true };
    rerender(<SavingsGoalForm initialData={goal} />);
    expect(screen.getByText("연결할 저축 계좌")).toBeInTheDocument();
    expect(screen.queryByLabelText("현재 금액")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "수정" }));
    await waitFor(() => expect(h.link).toHaveBeenCalledTimes(1));
    expect(h.link).toHaveBeenCalledWith({ goalId: "g", assetIds: ["s"], currentlyLinked: ["s"] });
  });

  it("캐시된 자산이 있으면 백그라운드 새로고침이 실패해도 연결 변경을 저장한다", async () => {
    h.assets = { data: [linkedAccount], isSuccess: false };
    render(<SavingsGoalForm initialData={goal} />);
    fireEvent.click(screen.getByRole("button", { name: "수정" }));
    await waitFor(() => expect(h.link).toHaveBeenCalledTimes(1));
    expect(h.link).toHaveBeenCalledWith({ goalId: "g", assetIds: ["s"], currentlyLinked: ["s"] });
  });
});
