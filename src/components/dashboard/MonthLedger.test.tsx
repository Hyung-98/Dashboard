import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("echarts-for-react", () => ({ default: () => null }));

import { MonthLedger } from "./MonthLedger";

describe("MonthLedger", () => {
  const today = new Date(2026, 11, 18);

  it("지난달·오늘 이후 지출은 이번 달 합계에서 제외한다", () => {
    render(
      <MonthLedger
        today={today}
        isDark={false}
        totalIncome={0}
        monthBudget={0}
        expenses={[
          { occurred_at: "2026-11-30", amount: 999 }, // 시간대 차이로 들어온 지난달 마지막 날
          { occurred_at: "2026-12-01", amount: 1000 },
          { occurred_at: "2026-12-18", amount: 2000 },
          { occurred_at: "2026-12-20", amount: 5000 }, // 오늘 이후
        ]}
      />
    );
    expect(screen.getByText("3,000원", { selector: "strong" })).toBeInTheDocument();
  });

  it("예산을 넘으면 초과 금액을 알려 준다", () => {
    render(
      <MonthLedger
        today={today}
        isDark={false}
        totalIncome={0}
        monthBudget={1000}
        expenses={[{ occurred_at: "2026-12-02", amount: 1500 }]}
      />
    );
    expect(screen.getByText(/넘었어요/)).toBeInTheDocument();
    expect(screen.getByText("500원", { selector: "strong" })).toBeInTheDocument();
  });
});
