import { useMemo, useState } from "react";
import { useAssets, useDeleteAsset } from "@/api/hooks";
import { Table, TableSkeleton, Modal } from "@/components/ui";
import { AssetForm } from "@/components/forms";
import type { Column } from "@/components/ui";
import type { AssetWithCategory } from "@/types/domain";
import { won } from "@/lib/format";

export function Assets() {
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [editingAsset, setEditingAsset] = useState<AssetWithCategory | null>(null);
  const { data: assets = [], isLoading, isError, error } = useAssets();
  const deleteAsset = useDeleteAsset();

  const columns: Column<AssetWithCategory>[] = [
    {
      key: "name",
      header: "자산명",
      render: (row) => row.name,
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
      render: (row) => won(Number(row.amount)),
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
          <button type="button" className="btn-edit" onClick={() => setEditingAsset(row)}>
            수정
          </button>
          <button
            type="button"
            className="btn-danger"
            onClick={() => {
              if (window.confirm("이 자산을 삭제할까요?")) deleteAsset.mutate(row.id);
            }}
          >
            삭제
          </button>
        </span>
      ),
    },
  ];

  const summary = useMemo(() => {
    const total = assets.reduce((sum, a) => sum + Number(a.amount), 0);
    const byCat = new Map<string, number>();
    for (const a of assets) {
      const name = a.categories?.name ?? "기타";
      byCat.set(name, (byCat.get(name) ?? 0) + Number(a.amount));
    }
    const top = [...byCat.entries()].sort((a, b) => b[1] - a[1])[0];
    return { total, top, count: assets.length };
  }, [assets]);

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
        <button type="button" className="btn-primary" onClick={() => setAddModalOpen(true)}>
          자산 추가
        </button>
      </header>
      {!isLoading && summary.count > 0 && (
        <p className="page-summary">
          자산은 모두 <strong>{won(summary.total)}</strong>이에요.
          {summary.top && summary.total > 0 && (
            <>
              {" "}
              가장 큰 비중은 {summary.top[0]}(<strong>{Math.round((summary.top[1] / summary.total) * 100)}%</strong>)이에요.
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
          onSuccess={() => {
            setAddModalOpen(false);
            setEditingAsset(null);
          }}
        />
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
    </div>
  );
}
