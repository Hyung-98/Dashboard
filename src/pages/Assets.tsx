import { useMemo, useState } from "react";
import { useAssetBalances, useAssets, useDeleteAsset, useDeleteTransfer, useTransfers } from "@/api/hooks";
import { Table, TableSkeleton, Modal } from "@/components/ui";
import { AssetForm, ReconcileForm, TransferForm } from "@/components/forms";
import type { Column } from "@/components/ui";
import type { AssetWithCategory, TransferWithAssets } from "@/types/domain";
import { won } from "@/lib/format";
import { assetKindOf, assetTotals, balanceMap, isTrackedAsset, signedAssetValue } from "@/lib/assetBalance";
import { monthDayLabel } from "@/lib/cardCycle";

/** 음수는 −1,000원처럼 */
function ledgerWon(value: number): string {
  return value < 0 ? `−${won(-value)}` : won(value);
}

const KIND_LABEL = { manual: "", account: "계좌", card: "카드" } as const;

export function Assets() {
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [editingAsset, setEditingAsset] = useState<AssetWithCategory | null>(null);
  const [reconcilingAsset, setReconcilingAsset] = useState<AssetWithCategory | null>(null);
  const [transferOpen, setTransferOpen] = useState(false);
  const { data: assets = [], isLoading, isError, error } = useAssets();
  const { data: balanceRows = [] } = useAssetBalances();
  const deleteAsset = useDeleteAsset();

  const balances = useMemo(() => balanceMap(balanceRows), [balanceRows]);
  const trackedAssets = useMemo(() => assets.filter(isTrackedAsset), [assets]);
  const hasAccount = trackedAssets.some((a) => assetKindOf(a) === "account");
  const assetNames = useMemo(() => new Map(assets.map((a) => [a.id, a.name])), [assets]);
  const accountIds = useMemo(
    () => new Set(assets.filter((a) => assetKindOf(a) === "account").map((a) => a.id)),
    [assets]
  );

  /** 계좌·카드의 계산된 잔액(카드는 갚을 돈, 양수) */
  const rawBalance = (row: AssetWithCategory) => balances.get(row.id)?.balance ?? Number(row.amount);

  const subline = (row: AssetWithCategory): string | null => {
    const kind = assetKindOf(row);
    if (kind === "manual") return null;
    const b = balances.get(row.id);
    const base = `${monthDayLabel(row.updated_at)} 맞춤 · 거래 ${b?.pending_count ?? 0}건 반영`;
    if (kind === "account") return base;
    // 결제 계좌가 없거나 더 이상 계좌가 아니면 자동 결제가 되지 않는다
    if (!row.pay_account_id || !accountIds.has(row.pay_account_id)) return `${base} · 결제 계좌를 정해 주세요`;
    if (b?.next_billing_date && (b.next_billing_amount ?? 0) > 0) {
      return `${monthDayLabel(b.next_billing_date)} 결제 예정 · ${won(b.next_billing_amount ?? 0)}`;
    }
    return base;
  };

  const columns: Column<AssetWithCategory>[] = [
    {
      key: "name",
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

  const summary = useMemo(() => {
    const { net, cardDebt } = assetTotals(assets, balances);
    const byCat = new Map<string, number>();
    for (const a of assets) {
      if (assetKindOf(a) === "card") continue;
      const name = a.categories?.name ?? "기타";
      byCat.set(name, (byCat.get(name) ?? 0) + signedAssetValue(a, balances));
    }
    const positiveTotal = [...byCat.values()].filter((v) => v > 0).reduce((s, v) => s + v, 0);
    const top = [...byCat.entries()].sort((a, b) => b[1] - a[1])[0];
    return { total: net, cardDebt, top, positiveTotal, count: assets.length };
  }, [assets, balances]);

  if (isError) {
    return (
      <div className="error-alert" role="alert">
        <p>오류: {error?.message ?? "데이터를 불러오지 못했습니다."}</p>
      </div>
    );
  }

  return (
    <div>
      <header className="page-header">
        <h1>자산 현황</h1>
        <div className="page-header-actions">
          {hasAccount && (
            <button type="button" className="btn-secondary" onClick={() => setTransferOpen(true)}>
              이체
            </button>
          )}
          <button type="button" className="btn-primary" onClick={() => setAddModalOpen(true)}>
            자산 추가
          </button>
        </div>
      </header>
      {!isLoading && summary.count > 0 && (
        <p className="page-summary">
          {summary.cardDebt > 0 ? (
            <>
              갚을 카드값 <strong>{won(summary.cardDebt)}</strong>을 빼면 자산은 모두{" "}
              <strong>{ledgerWon(summary.total)}</strong>이에요.
            </>
          ) : (
            <>
              자산은 모두 <strong>{ledgerWon(summary.total)}</strong>이에요.
            </>
          )}
          {summary.top && summary.top[1] > 0 && summary.positiveTotal > 0 && (
            <>
              {" "}
              가장 큰 비중은 {summary.top[0]}(<strong>{Math.round((summary.top[1] / summary.positiveTotal) * 100)}%</strong>)이에요.
            </>
          )}
          <span className="page-summary-note">주식 평가금액은 주식 화면에서 따로 보여 드려요.</span>
        </p>
      )}
      <Modal
        open={addModalOpen || editingAsset != null}
        onClose={() => {
          setAddModalOpen(false);
          setEditingAsset(null);
        }}
        title={editingAsset ? "자산 수정" : "자산 추가"}
      >
        <AssetForm
          key={editingAsset?.id ?? "new"}
          initialData={editingAsset ?? undefined}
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
      <Modal open={transferOpen} onClose={() => setTransferOpen(false)} title="이체">
        {transferOpen && <TransferForm assets={trackedAssets} onSuccess={() => setTransferOpen(false)} />}
      </Modal>
      {isLoading ? (
        <TableSkeleton rows={6} cols={5} />
      ) : (
        <Table<AssetWithCategory>
          columns={columns}
          data={assets}
          getRowKey={(row) => row.id}
          emptyMessage="아직 자산이 없어요. 예금·적금·보증금 같은 자산을 추가해 보세요."
        />
      )}
      {hasAccount && <RecentTransfers assetNames={assetNames} />}
    </div>
  );
}

function RecentTransfers({ assetNames }: { assetNames: Map<string, string> }) {
  const { data: transfers = [], isLoading } = useTransfers();
  const deleteTransfer = useDeleteTransfer();
  const name = (id: string, embedded: { name: string } | null) => embedded?.name ?? assetNames.get(id) ?? "-";

  const columns: Column<TransferWithAssets>[] = [
    {
      key: "occurred_at",
      header: "날짜",
      render: (row) => <span className="cell-muted">{row.occurred_at}</span>,
    },
    {
      key: "route",
      header: "보낸 곳 → 받은 곳",
      render: (row) => `${name(row.from_asset_id, row.from_asset)} → ${name(row.to_asset_id, row.to_asset)}`,
    },
    {
      key: "amount",
      header: "금액",
      align: "right",
      render: (row) => won(Number(row.amount)),
    },
    {
      key: "memo",
      header: "메모",
      render: (row) => (
        <span>
          {row.memo || <span className="cell-muted">-</span>}
          {row.source === "card_auto" && <span className="cell-muted"> · 자동 결제</span>}
        </span>
      ),
    },
    {
      key: "actions",
      header: "작업",
      render: (row) =>
        row.source === "manual" ? (
          <span onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="btn-danger"
              onClick={() => {
                if (window.confirm("이 이체를 삭제할까요?")) deleteTransfer.mutate(row.id);
              }}
            >
              삭제
            </button>
          </span>
        ) : (
          <span className="cell-muted">-</span>
        ),
    },
  ];

  return (
    <section aria-labelledby="recent-transfers-title">
      <header className="section-head">
        <h2 id="recent-transfers-title">최근 이체</h2>
      </header>
      {isLoading ? (
        <TableSkeleton rows={3} cols={5} />
      ) : (
        <Table<TransferWithAssets>
          columns={columns}
          data={transfers}
          getRowKey={(row) => row.id}
          emptyMessage="아직 이체가 없어요. 카드 대금은 결제일에 자동으로 기록돼요."
        />
      )}
    </section>
  );
}
