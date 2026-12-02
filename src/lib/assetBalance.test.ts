import { describe, expect, it } from "vitest";
import { assetCompositionByCategory, assetTotals, balanceMap, signedAssetValue } from "./assetBalance";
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
