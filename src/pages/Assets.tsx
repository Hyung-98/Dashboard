import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useAssetBalances, useAssets, useDeleteAsset, useStockHoldings, useStockPrices } from "@/api/hooks";
import { Table, TableSkeleton, Modal } from "@/components/ui";
import { AssetForm, ReconcileForm } from "@/components/forms";
import type { Column } from "@/components/ui";
import type { AssetWithCategory } from "@/types/domain";
import type { AssetKind } from "@/types/database";
import { won } from "@/lib/format";
import {
  assetKindOf,
  assetTabOf,
  balanceMap,
  isTrackedAsset,
  moneySummary,
  signedAssetValue,
  type AssetTab,
} from "@/lib/assetBalance";
import { monthDayLabel } from "@/lib/cardCycle";
import { totalMarketValueKRW, unvaluedHoldingCount } from "@/lib/stockValuation";
import { Stocks } from "@/pages/Stocks";

/** 음수는 −1,000원처럼 */
function ledgerWon(value: number): string {
  return value < 0 ? `−${won(-value)}` : won(value);
}

const KIND_LABEL: Record<AssetKind, string> = { manual: "", account: "입출금", savings: "저축", card: "카드" };

const TABS: { id: AssetTab; label: string; empty: string }[] = [
  {
    id: "spending",
    label: "입출금·카드",
    empty: "아직 입출금 계좌나 카드가 없어요. 월급통장, 신용카드를 추가하면 잔액과 카드값을 자동으로 계산해요.",
  },
  {
    id: "savings",
    label: "저축",
    empty: "아직 저축 계좌가 없어요. 예금·적금을 추가하면 저축 목표에 연결할 수 있어요.",
  },
  { id: "invest", label: "투자", empty: "" },
  { id: "other", label: "기타", empty: "아직 자산이 없어요. 보증금·현금처럼 금액을 직접 적어 두는 자산을 추가해 보세요." },
];

function isTab(value: string | null): value is AssetTab {
  return TABS.some((t) => t.id === value);
}

export function Assets() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [editingAsset, setEditingAsset] = useState<AssetWithCategory | null>(null);
  const [reconcilingAsset, setReconcilingAsset] = useState<AssetWithCategory | null>(null);
  const { data: assets = [], isLoading, isError, error } = useAssets();
  const { data: balanceRows = [] } = useAssetBalances();
  const { data: holdings = [], isLoading: holdingsLoading } = useStockHoldings();
  const { data: quotes = {}, isLoading: pricesLoading } = useStockPrices(holdings);
  const deleteAsset = useDeleteAsset();

  const balances = useMemo(() => balanceMap(balanceRows), [balanceRows]);
  const accountIds = useMemo(
    () => new Set(assets.filter((a) => assetKindOf(a) === "account").map((a) => a.id)),
    [assets]
  );
  const stockValue = useMemo(() => totalMarketValueKRW(holdings, quotes), [holdings, quotes]);
  const summary = useMemo(() => moneySummary(assets, balances, stockValue), [assets, balances, stockValue]);
  // 보유 주식이나 시세를 불러오는 중이면 순자산을 아직 보여 주지 않는다 (주식이 빠진 값이 완성된 값처럼 보이지 않게)
  const stockPending = holdingsLoading || (holdings.length > 0 && pricesLoading);
  const unvaluedCount = useMemo(
    () => (stockPending ? 0 : unvaluedHoldingCount(holdings, quotes)),
    [stockPending, holdings, quotes]
  );

  // 계좌·카드가 없는 사용자는 기존 화면과 같은 '기타' 탭이 먼저 열린다
  const paramTab = searchParams.get("tab");
  const tab: AssetTab = isTab(paramTab) ? paramTab : assets.some(isTrackedAsset) ? "spending" : "other";
  const selectTab = (id: AssetTab) => setSearchParams({ tab: id }, { replace: true });
  const tabAssets = useMemo(() => assets.filter((a) => tab !== "invest" && assetTabOf(a) === tab), [assets, tab]);

  /** 계좌·카드의 계산된 잔액(카드는 갚을 돈, 양수) */
  const rawBalance = (row: AssetWithCategory) => balances.get(row.id)?.balance ?? Number(row.amount);

  const subline = (row: AssetWithCategory): string | null => {
    const kind = assetKindOf(row);
    if (kind === "manual") return null;
    const b = balances.get(row.id);
    const base = `${monthDayLabel(row.updated_at)} 맞춤 · 거래 ${b?.pending_count ?? 0}건 반영`;
    if (kind !== "card") return base;
    // 결제 계좌가 없거나 더 이상 입출금 계좌가 아니면 자동 결제가 되지 않는다
    if (!row.pay_account_id || !accountIds.has(row.pay_account_id)) return `${base} · 결제 계좌를 정해 주세요`;
    if (b?.next_billing_date && (b.next_billing_amount ?? 0) > 0) {
      return `${monthDayLabel(b.next_billing_date)} 결제 예정 · ${won(b.next_billing_amount ?? 0)}`;
    }
    return base;
  };

  const columns: Column<AssetWithCategory>[] = [
    {
      key: "name",
      wrap: true,
      header: "자산명",
      render: (row) => {
        const kind = assetKindOf(row);
        const sub = subline(row);
        return (
          <span>
            {row.name}
            {kind !== "manual" && <span className="cell-muted"> · {KIND_LABEL[kind]}</span>}
            {sub && (
              <span className="cell-muted" style={{ display: "block", fontSize: "0.8125rem" }}>
                {sub}
              </span>
            )}
          </span>
        );
      },
    },
    {
      key: "category",
      header: "카테고리",
      render: (row) => row.categories?.name ?? "-",
    },
    {
      key: "amount",
      header: "금액",
      align: "right",
      render: (row) => {
        const value = signedAssetValue(row, balances);
        return <span className={value < 0 ? "is-minus" : undefined}>{ledgerWon(value)}</span>;
      },
    },
    {
      key: "updated_at",
      header: "갱신일",
      render: (row) => <span className="cell-muted">{row.updated_at}</span>,
    },
    {
      key: "actions",
      header: "작업",
      render: (row) => (
        <span onClick={(e) => e.stopPropagation()}>
          {isTrackedAsset(row) && (
            <button type="button" className="btn-edit" onClick={() => setReconcilingAsset(row)}>
              실제 잔액 맞추기
            </button>
          )}
          <button type="button" className="btn-edit" onClick={() => setEditingAsset(row)}>
            수정
          </button>
          <button
            type="button"
            className="btn-danger"
            onClick={() => {
              const msg = isTrackedAsset(row)
                ? "이 자산을 삭제할까요? 이 자산과 관련된 이체도 함께 삭제돼요."
                : "이 자산을 삭제할까요?";
              if (window.confirm(msg)) deleteAsset.mutate(row.id);
            }}
          >
            삭제
          </button>
        </span>
      ),
    },
  ];

  if (isError) {
    return (
      <div className="error-alert" role="alert">
        <p>오류: {error?.message ?? "데이터를 불러오지 못했습니다."}</p>
      </div>
    );
  }

  const currentTab = TABS.find((t) => t.id === tab) ?? TABS[0]!;
  const hasAny = assets.length > 0 || holdings.length > 0;

  return (
    <div>
      <header className="page-header">
        <h1>자산</h1>
        {tab !== "invest" && (
          <button type="button" className="btn-primary" onClick={() => setAddModalOpen(true)}>
            자산 추가
          </button>
        )}
      </header>
      {!isLoading && hasAny && (
        <p className="page-summary" aria-live="polite">
          {stockPending ? (
            <>순자산은 주식 시세를 불러온 뒤 보여 드려요.</>
          ) : (
            <>
              순자산은 <strong>{ledgerWon(summary.net)}</strong>이에요.
            </>
          )}
          {summary.hasSpendingAccount && (
            <>
              {" "}
              쓸 수 있는 돈 <strong>{ledgerWon(summary.spendable)}</strong>
              {summary.cardDebt > 0 && <> (갚을 카드값 {won(summary.cardDebt)} 뺌)</>}
              {summary.hasSavingsAccount ? "," : "이에요."}
            </>
          )}
          {summary.hasSavingsAccount && (
            <>
              {" "}
              모은 돈 <strong>{won(summary.saved)}</strong>이에요.
            </>
          )}
          {!stockPending && unvaluedCount > 0 && (
            <span className="page-summary-note tag-warning">
              시세를 불러오지 못한 주식 {unvaluedCount}종목은 빼고 계산했어요.
            </span>
          )}
          {summary.stock > 0 && !stockPending && (
            <span className="page-summary-note">주식 평가금액 {won(summary.stock)}을 포함했어요.</span>
          )}
        </p>
      )}
      <div className="page-tabs" role="tablist" aria-label="자산 종류">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`asset-tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls="asset-tabpanel"
            onClick={() => selectTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div id="asset-tabpanel" role="tabpanel" aria-labelledby={`asset-tab-${tab}`}>
        {tab === "invest" ? (
          <Stocks embedded />
        ) : isLoading ? (
          <TableSkeleton rows={6} cols={5} />
        ) : (
          <Table<AssetWithCategory>
            columns={columns}
            data={tabAssets}
            getRowKey={(row) => row.id}
            emptyMessage={currentTab.empty}
          />
        )}
      </div>
      <Modal
        open={addModalOpen || editingAsset != null}
        onClose={() => {
          setAddModalOpen(false);
          setEditingAsset(null);
        }}
        title={editingAsset ? "자산 수정" : "자산 추가"}
      >
        <AssetForm
          key={editingAsset?.id ?? `new-${tab}`}
          initialData={editingAsset ?? undefined}
          defaultKind={tab === "spending" ? "account" : tab === "savings" ? "savings" : "manual"}
          currentBalance={editingAsset && isTrackedAsset(editingAsset) ? rawBalance(editingAsset) : undefined}
          onSuccess={() => {
            setAddModalOpen(false);
            setEditingAsset(null);
          }}
        />
      </Modal>
      <Modal open={reconcilingAsset != null} onClose={() => setReconcilingAsset(null)} title="실제 잔액 맞추기">
        {reconcilingAsset && (
          <ReconcileForm
            key={reconcilingAsset.id}
            asset={reconcilingAsset}
            currentBalance={rawBalance(reconcilingAsset)}
            onSuccess={() => setReconcilingAsset(null)}
          />
        )}
      </Modal>
    </div>
  );
}
