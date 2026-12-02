import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/api/hooks", () => ({
  usePortfolioTargets: () => ({
    data: [
      { id: "p1", symbol: "005930", market: "KR", target_pct: 60 },
      { id: "p2", symbol: "000660", market: "KR", target_pct: 40 },
    ],
    isLoading: false,
  }),
}));
vi.mock("@/components/forms", () => ({ PortfolioTargetForm: () => null }));

import { PortfolioAllocationCharts } from "./PortfolioAllocationCharts";

describe("PortfolioAllocationCharts", () => {
  it("보유 종목을 삭제해도 남아 있는 목표 비중을 0%로 함께 보여 준다", () => {
    const holdings = [
      { id: "h1", symbol: "005930", market: "KR", name: "삼성전자", quantity: 10, average_buy_price: 60000 },
    ] as never;
    const quotes = { "KR:005930": { price: 70000, currency: "KRW", krwPrice: 70000 } } as never;
    render(<PortfolioAllocationCharts holdings={holdings} quotes={quotes} pricesLoading={false} />);
    expect(screen.getByText("삼성전자")).toBeInTheDocument();
    expect(screen.getByText("000660")).toBeInTheDocument();
    expect(screen.getByText("목표 40.0%", { exact: false })).toBeInTheDocument();
  });
});
