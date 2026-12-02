import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/api/hooks", () => ({
  useCreateStockTransaction: () => ({ mutate: vi.fn(), isPending: false }),
}));

import { StockTransactionForm } from "./StockTransactionForm";

describe("StockTransactionForm", () => {
  const originalTZ = process.env.TZ;
  beforeAll(() => {
    process.env.TZ = "Asia/Seoul";
  });
  afterAll(() => {
    process.env.TZ = originalTZ;
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("거래일 기본값은 현지(KST) 오늘이다 — 오전 9시 전에도 어제로 밀리지 않는다", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-02T08:00:00+09:00")); // UTC로는 12월 1일
    render(<StockTransactionForm />);
    expect(screen.getByLabelText(/거래일/)).toHaveValue("2026-12-02");
  });
});
