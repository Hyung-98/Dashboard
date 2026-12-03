import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useAssets, useDeleteTransfer, useTransfers } from "@/api/hooks";
import { Modal, Table, TableSkeleton } from "@/components/ui";
import type { Column } from "@/components/ui";
import { TransferForm } from "@/components/forms";
import { won } from "@/lib/format";
import { assetKindOf, isBankAccount, isBrokerCash, isTrackedAsset } from "@/lib/assetBalance";
import type { TransferWithAssets } from "@/types/domain";

/** 계좌·카드 사이 이체 (카드 대금, 적금 납입 등). 지출·수입 통계에는 들어가지 않는다. */
export function Transfers() {
  const [formOpen, setFormOpen] = useState(false);
  const { data: assets = [], isLoading: assetsLoading } = useAssets();
  const { data: transfers = [], isLoading, isError, error } = useTransfers();
  const deleteTransfer = useDeleteTransfer();

  // 이체할 수 있는 곳: 계좌·카드와 증권 계좌 예수금(은행 → 증권사로 보낸 돈)
  const trackedAssets = useMemo(() => assets.filter((a) => isTrackedAsset(a) || isBrokerCash(a)), [assets]);
  const hasBankAccount = trackedAssets.some(isBankAccount);
  const assetById = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets]);

  const nameOf = (id: string, embedded: { name: string } | null) => embedded?.name ?? assetById.get(id)?.name ?? "-";
  const fromSavings = (row: TransferWithAssets) => {
    const kind = row.from_asset?.kind ?? assetById.get(row.from_asset_id)?.kind;
    return assetKindOf({ kind }) === "savings";
  };

  const columns: Column<TransferWithAssets>[] = [
    {
      key: "occurred_at",
      header: "날짜",
      render: (row) => <span className="cell-muted">{row.occurred_at}</span>,
    },
    {
      key: "route",
      wrap: true,
      header: "보낸 곳 → 받은 곳",
      render: (row) => (
        <span>
          {nameOf(row.from_asset_id, row.from_asset)} → {nameOf(row.to_asset_id, row.to_asset)}
          {fromSavings(row) && <span className="tag-warning"> 저축에서 꺼냄</span>}
        </span>
      ),
    },
    {
      key: "amount",
      header: "금액",
      align: "right",
      render: (row) => won(Number(row.amount)),
    },
    {
      key: "memo",
      wrap: true,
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
        <h1>이체</h1>
        {hasBankAccount && (
          <button type="button" className="btn-primary" onClick={() => setFormOpen(true)}>
            이체 기록
          </button>
        )}
      </header>
      {!assetsLoading && !hasBankAccount ? (
        <p className="page-summary">
          계좌를 추가하면 이체를 기록할 수 있어요. <Link to="/assets">자산 화면에서 계좌 추가하기</Link>
        </p>
      ) : (
        <p className="page-summary">
          카드 대금, 적금 납입처럼 내 계좌 사이에서 옮긴 돈이에요. 지출·수입 통계와 예산에는 들어가지 않아요.
          <span className="page-summary-note">최근 20건을 보여 드려요. 카드 대금은 결제일에 자동으로 기록돼요.</span>
        </p>
      )}
      <Modal open={formOpen} onClose={() => setFormOpen(false)} title="이체">
        {formOpen && <TransferForm assets={trackedAssets} onSuccess={() => setFormOpen(false)} />}
      </Modal>
      {isLoading ? (
        <TableSkeleton rows={5} cols={5} />
      ) : (
        <Table<TransferWithAssets>
          columns={columns}
          data={transfers}
          getRowKey={(row) => row.id}
          emptyMessage="아직 이체가 없어요."
        />
      )}
    </div>
  );
}
