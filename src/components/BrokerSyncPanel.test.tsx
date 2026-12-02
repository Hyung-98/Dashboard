import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({
  status: undefined as unknown,
  assets: [] as unknown[],
  mutate: vi.fn(),
}));

vi.mock("@/api/hooks", () => ({
  useBrokerStatus: () => ({ data: h.status }),
  useBrokerSync: () => ({ mutate: h.mutate, isPending: false, isSuccess: false, error: null, variables: undefined }),
  useAssets: () => ({ data: h.assets }),
  useAssetBalances: () => ({ data: [] }),
}));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));

import { BrokerSyncPanel } from "./BrokerSyncPanel";
import { duplicatedSymbols } from "@/lib/brokerSync";

describe("BrokerSyncPanel", () => {
  beforeEach(() => {
    h.mutate.mockClear();
    h.assets = [];
  });

  it("연동이 꺼진 사용자(다른 사용자·익명 체험)에게는 아무것도 보이지 않는다", () => {
    h.status = { enabled: false };
    const { container } = render(<BrokerSyncPanel />);
    expect(container).toBeEmptyDOMElement();
  });

  it("소유자에게는 나무 가져오기 버튼, 토스는 준비 중", () => {
    h.status = {
      enabled: true,
      brokers: { nh: { configured: true }, toss: { configured: false, supported: false } },
      lastRuns: { nh: { broker: "nh", started_at: "2026-12-02T13:40:00Z", finished_at: null, status: "ok", error_code: null, holdings_count: 7 } },
    };
    render(<BrokerSyncPanel />);
    const nh = screen.getByRole("button", { name: /나무에서 가져오기/ });
    expect(nh).toBeEnabled();
    expect(screen.getByRole("button", { name: /토스에서 가져오기 \(준비 중\)/ })).toBeDisabled();
    expect(screen.getByText(/나무 마지막 동기화: .* 7종목/)).toBeInTheDocument();
    fireEvent.click(nh);
    expect(h.mutate).toHaveBeenCalledWith("nh");
  });

  it("키가 없으면 버튼을 누를 수 없다", () => {
    h.status = { enabled: true, brokers: { nh: { configured: false }, toss: { configured: false, supported: false } } };
    render(<BrokerSyncPanel />);
    expect(screen.getByRole("button", { name: /나무에서 가져오기/ })).toBeDisabled();
  });

  it("예수금 자산이 있으면 목록으로 보여 준다", () => {
    h.status = { enabled: false };
    h.assets = [{ id: "c", name: "나무 예수금 (8901)", amount: 420000, updated_at: "2026-12-02", kind: "manual", broker_source: "nh" }];
    render(<BrokerSyncPanel />);
    expect(screen.getByText("나무 예수금 (8901)")).toBeInTheDocument();
    expect(screen.getByText("420,000원")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("duplicatedSymbols", () => {
  it("직접 입력과 증권사 종목이 겹치는 것만", () => {
    expect(
      duplicatedSymbols([
        { market: "KR", symbol: "005930", source: "manual" },
        { market: "KR", symbol: "005930", source: "nh" },
        { market: "US", symbol: "AAPL", source: "nh" },
        { market: "US", symbol: "KO" },
      ])
    ).toEqual(["005930"]);
  });
});
