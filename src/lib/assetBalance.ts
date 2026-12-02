import type { AssetBalance } from "@/types/domain";
import type { AssetKind } from "@/types/database";

type AssetLike = { id: string; kind?: AssetKind | null; amount: number | string; broker_source?: string | null };

/** 증권사에서 가져온 예수금 자산인지 */
export function isBrokerCash(asset: { broker_source?: string | null }): boolean {
  return asset.broker_source != null;
}

export function assetKindOf(asset: { kind?: AssetKind | null }): AssetKind {
  return asset.kind ?? "manual";
}

/** 계좌·카드처럼 기록에서 계산되는 자산인지 */
export function isTrackedAsset(asset: { kind?: AssetKind | null }): boolean {
  return assetKindOf(asset) !== "manual";
}

export function balanceMap(balances: AssetBalance[]): Map<string, AssetBalance> {
  return new Map(balances.map((b) => [b.asset_id, b]));
}

/**
 * 화면에 쓸 금액. 계좌·카드는 asset_balances 값을, 아직 불러오지 못했거나 직접 입력이면 amount를 쓴다.
 * 카드는 갚을 돈이므로 음수로 돌려준다.
 */
export function signedAssetValue(asset: AssetLike, balances: Map<string, AssetBalance>): number {
  const raw = balances.get(asset.id)?.balance ?? Number(asset.amount);
  return assetKindOf(asset) === "card" ? -raw : raw;
}

export interface AssetTotals {
  /** 카드 갚을 돈을 뺀 순자산 */
  net: number;
  /** 카드 갚을 돈 합계 (양수) */
  cardDebt: number;
}

export function assetTotals(assets: AssetLike[], balances: Map<string, AssetBalance>): AssetTotals {
  let net = 0;
  let cardDebt = 0;
  for (const a of assets) {
    const v = signedAssetValue(a, balances);
    net += v;
    if (assetKindOf(a) === "card") cardDebt -= v;
  }
  return { net, cardDebt };
}

/** 구성 차트용: 카드는 빼고, 카테고리별로 더한 양수 조각만 */
export function assetCompositionByCategory<T extends AssetLike & { categories?: { name: string } | null }>(
  assets: T[],
  balances: Map<string, AssetBalance>
): { name: string; value: number }[] {
  const byCat = new Map<string, number>();
  for (const a of assets) {
    if (assetKindOf(a) === "card") continue;
    const name = a.categories?.name ?? "기타";
    byCat.set(name, (byCat.get(name) ?? 0) + signedAssetValue(a, balances));
  }
  // 음수(마이너스 통장)는 원형 차트에 그릴 수 없어 뺀다. 직접 입력 자산은 0 이상이라 기존과 같다.
  return [...byCat.entries()].filter(([, v]) => v >= 0).map(([name, value]) => ({ name, value }));
}

/** 입출금 계좌 또는 저축 계좌 (잔액을 기록으로 계산하는 계좌) */
export function isBankAccount(asset: { kind?: AssetKind | null }): boolean {
  const kind = assetKindOf(asset);
  return kind === "account" || kind === "savings";
}

export interface MoneySummary {
  /** 순자산 = 입출금 + 저축 + 직접 입력 + 주식 − 카드값 */
  net: number;
  /** 쓸 수 있는 돈 = 입출금 계좌 − 카드값 */
  spendable: number;
  /** 모은 돈 = 저축 계좌 합계 */
  saved: number;
  /** 직접 입력 자산 합계 (증권 예수금 제외) */
  other: number;
  /** 증권 계좌 예수금 (투자 탭) */
  brokerCash: number;
  /** 주식 평가금액 */
  stock: number;
  /** 카드 갚을 돈 (양수) */
  cardDebt: number;
  hasSpendingAccount: boolean;
  hasSavingsAccount: boolean;
}

/** 자산 화면과 대시보드가 같이 쓰는 돈 요약 */
export function moneySummary(
  assets: AssetLike[],
  balances: Map<string, AssetBalance>,
  stockValue: number
): MoneySummary {
  let account = 0;
  let saved = 0;
  let other = 0;
  let brokerCash = 0;
  let cardDebt = 0;
  let hasSpendingAccount = false;
  let hasSavingsAccount = false;
  for (const a of assets) {
    const v = signedAssetValue(a, balances);
    switch (assetKindOf(a)) {
      case "account":
        account += v;
        hasSpendingAccount = true;
        break;
      case "savings":
        saved += v;
        hasSavingsAccount = true;
        break;
      case "card":
        cardDebt -= v;
        break;
      default:
        if (isBrokerCash(a)) brokerCash += v;
        else other += v;
    }
  }
  const spendable = account - cardDebt;
  return {
    net: spendable + saved + other + brokerCash + stockValue,
    spendable,
    saved,
    other,
    brokerCash,
    stock: stockValue,
    cardDebt,
    hasSpendingAccount,
    hasSavingsAccount,
  };
}

export type AssetTab = "spending" | "savings" | "invest" | "other";

/** 자산이 들어갈 탭 (증권 예수금은 투자 탭) */
export function assetTabOf(asset: { kind?: AssetKind | null; broker_source?: string | null }): AssetTab {
  if (isBrokerCash(asset)) return "invest";
  switch (assetKindOf(asset)) {
    case "account":
    case "card":
      return "spending";
    case "savings":
      return "savings";
    default:
      return "other";
  }
}

export interface GoalProgress {
  /** 모은 금액: 연결된 저축 계좌가 있으면 그 잔액 합, 없으면 직접 입력한 current_amount */
  current: number;
  /** 연결된 저축 계좌 */
  linked: { id: string; name: string }[];
}

export function goalProgress(
  goal: { id: string; current_amount: number | string },
  assets: (AssetLike & { name: string; savings_goal_id?: string | null })[],
  balances: Map<string, AssetBalance>
): GoalProgress {
  const linked = assets.filter((a) => assetKindOf(a) === "savings" && a.savings_goal_id === goal.id);
  if (linked.length === 0) return { current: Number(goal.current_amount), linked: [] };
  return {
    current: linked.reduce((sum, a) => sum + signedAssetValue(a, balances), 0),
    linked: linked.map((a) => ({ id: a.id, name: a.name })),
  };
}
