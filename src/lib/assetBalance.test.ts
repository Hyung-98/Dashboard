import { describe, expect, it } from "vitest";
import {
  assetCompositionByCategory,
  assetTabOf,
  assetTotals,
  balanceMap,
  goalProgress,
  moneySummary,
  signedAssetValue,
} from "./assetBalance";
import type { AssetBalance } from "@/types/domain";

const bal = (asset_id: string, kind: AssetBalance["kind"], balance: number): AssetBalance => ({
  asset_id,
  kind,
  balance,
  pending_count: 0,
  next_billing_date: null,
  next_billing_amount: null,
});

describe("assetBalance", () => {
  const [manual, account, card] = [
    { id: "m", kind: "manual" as const, amount: 5000, categories: { name: "보증금" } },
    { id: "a", kind: "account" as const, amount: 1000, categories: { name: "예금" } },
    { id: "c", kind: "card" as const, amount: 0, categories: { name: "카드" } },
  ] as const;
  const assets = [manual, account, card];
  const balances = balanceMap([bal("m", "manual", 5000), bal("a", "account", 1500), bal("c", "card", 700)]);

  it("계좌는 계산된 잔액, 카드는 마이너스", () => {
    expect(signedAssetValue(account, balances)).toBe(1500);
    expect(signedAssetValue(card, balances)).toBe(-700);
  });

  it("합계에서 카드 갚을 돈을 뺀다", () => {
    expect(assetTotals(assets, balances)).toEqual({ net: 5800, cardDebt: 700 });
  });

  it("구성에서 카드는 제외", () => {
    expect(assetCompositionByCategory(assets, balances)).toEqual([
      { name: "보증금", value: 5000 },
      { name: "예금", value: 1500 },
    ]);
  });

  it("직접 입력만 있는 사용자는 기존과 같다 (kind 없음·잔액 미조회도 amount)", () => {
    const legacy = [
      { id: "x", amount: 300, categories: { name: "현금" } },
      { id: "y", amount: "200", categories: null },
    ];
    expect(assetTotals(legacy, new Map())).toEqual({ net: 500, cardDebt: 0 });
    expect(assetCompositionByCategory(legacy, new Map())).toEqual([
      { name: "현금", value: 300 },
      { name: "기타", value: 200 },
    ]);
  });
});

describe("moneySummary", () => {
  const assets = [
    { id: "m", kind: "manual" as const, amount: 5000 },
    { id: "a", kind: "account" as const, amount: 0 },
    { id: "s", kind: "savings" as const, amount: 0 },
    { id: "c", kind: "card" as const, amount: 0 },
  ];
  const balances = balanceMap([
    bal("a", "account", 3000),
    bal("s", "savings", 10000),
    bal("c", "card", 700),
  ]);

  it("쓸 수 있는 돈·모은 돈·순자산", () => {
    expect(moneySummary(assets, balances, 2000)).toEqual({
      net: 2300 + 10000 + 5000 + 2000,
      spendable: 2300,
      saved: 10000,
      other: 5000,
      brokerCash: 0,
      stock: 2000,
      cardDebt: 700,
      hasSpendingAccount: true,
      hasSavingsAccount: true,
    });
  });

  it("직접 입력만 있으면 순자산 = 직접 입력 + 주식", () => {
    const s = moneySummary([{ id: "m", amount: 5000 }], new Map(), 1000);
    expect(s.net).toBe(6000);
    expect(s.hasSpendingAccount).toBe(false);
    expect(s.hasSavingsAccount).toBe(false);
  });

  it("탭: 입출금·카드 / 저축 / 기타", () => {
    expect(assets.map(assetTabOf)).toEqual(["other", "spending", "savings", "spending"]);
    expect(assetTabOf({})).toBe("other");
  });
});

describe("goalProgress", () => {
  const goal = { id: "g", current_amount: 777 };
  it("연결된 저축 계좌가 없으면 직접 입력한 금액", () => {
    expect(goalProgress(goal, [], new Map())).toEqual({ current: 777, linked: [] });
  });
  it("연결된 저축 계좌 잔액의 합 (꺼낸 돈은 잔액에 이미 반영)", () => {
    const assets = [
      { id: "s1", name: "적금", kind: "savings" as const, amount: 0, savings_goal_id: "g" },
      { id: "s2", name: "파킹", kind: "savings" as const, amount: 0, savings_goal_id: "g" },
      { id: "s3", name: "다른 목표", kind: "savings" as const, amount: 0, savings_goal_id: "x" },
    ];
    const balances = balanceMap([bal("s1", "savings", 1000), bal("s2", "savings", 500), bal("s3", "savings", 9)]);
    expect(goalProgress(goal, assets, balances)).toEqual({
      current: 1500,
      linked: [
        { id: "s1", name: "적금" },
        { id: "s2", name: "파킹" },
      ],
    });
  });
});

describe("증권 예수금", () => {
  it("순자산에는 넣고 기타·쓸 수 있는 돈에는 넣지 않는다, 투자 탭", () => {
    const assets = [
      { id: "m", kind: "manual" as const, amount: 5000 },
      { id: "b", kind: "manual" as const, amount: 3000, broker_source: "nh" },
    ];
    const s = moneySummary(assets, new Map(), 0);
    expect(s).toMatchObject({ net: 8000, other: 5000, brokerCash: 3000, spendable: 0 });
    expect(assetTabOf(assets[1]!)).toBe("invest");
  });
});
