import type { AssetBalance } from "@/types/domain";
import type { AssetKind } from "@/types/database";

type AssetLike = { id: string; kind?: AssetKind | null; amount: number | string };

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
