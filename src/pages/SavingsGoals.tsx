import { useMemo, useState } from "react";
import { useAssetBalances, useAssets, useSavingsGoals, useDeleteSavingsGoal } from "@/api/hooks";
import { balanceMap, goalProgress } from "@/lib/assetBalance";
import type { SavingsGoal } from "@/api/savingsGoals";
import { Table, TableSkeleton, Modal, Meter } from "@/components/ui";
import { won } from "@/lib/format";
import { SavingsGoalForm } from "@/components/forms";
import type { Column } from "@/components/ui";

function progressPercent(current: number, target: number): number {
  if (target <= 0) return 0;
  return Math.min(100, Math.round((current / target) * 100));
}

export function SavingsGoals() {
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<SavingsGoal | null>(null);
  const { data: goals = [], isLoading, isError, error } = useSavingsGoals();
  const deleteGoal = useDeleteSavingsGoal();
  const { data: assets = [] } = useAssets();
  const { data: balanceRows = [] } = useAssetBalances();
  const balances = useMemo(() => balanceMap(balanceRows), [balanceRows]);
  // 저축 계좌를 연결한 목표는 그 잔액 합이 모은 금액이다
  const progressOf = (goal: SavingsGoal) => goalProgress(goal, assets, balances);

  const columns: Column<SavingsGoal>[] = [
    {
      key: "name",
      wrap: true,
      header: "목표 이름",
      render: (row) => {
        const { linked } = progressOf(row);
        return (
          <span>
            {row.name}
            {linked.length > 0 && (
              <span className="cell-muted" style={{ display: "block", fontSize: "0.8125rem" }}>
                {linked.map((a) => a.name).join(", ")} 잔액으로 계산
              </span>
            )}
          </span>
        );
      },
    },
    {
      key: "target_amount",
      header: "목표 금액",
      align: "right",
      render: (row) => won(Number(row.target_amount)),
    },
    {
      key: "current_amount",
      header: "모은 금액",
      align: "right",
      render: (row) => won(progressOf(row).current),
    },
    {
      key: "progress",
      header: "진행률",
      render: (row) => {
        const pct = progressPercent(progressOf(row).current, Number(row.target_amount));
        return <Meter percent={pct} label={`${row.name} 달성률`} />;
      },
    },
    {
      key: "target_date",
      header: "목표일",
      render: (row) => <span className="cell-muted">{row.target_date ?? "-"}</span>,
    },
    {
      key: "actions",
      header: "작업",
      render: (row) => (
        <span onClick={(e) => e.stopPropagation()}>
          <button type="button" className="btn-edit" onClick={() => setEditingGoal(row)}>
            수정
          </button>
          <button
            type="button"
            className="btn-danger"
            onClick={() => {
              if (window.confirm("이 목표를 삭제할까요?")) deleteGoal.mutate(row.id);
            }}
          >
            삭제
          </button>
        </span>
      ),
    },
  ];

  const summary = useMemo(() => {
    const currents = goals.map((g) => goalProgress(g, assets, balances).current);
    const saved = currents.reduce((s, v) => s + v, 0);
    const done = goals.filter((g, i) => Number(g.target_amount) > 0 && (currents[i] ?? 0) >= Number(g.target_amount)).length;
    return { saved, done, count: goals.length };
  }, [goals, assets, balances]);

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
        <h1>저축 목표</h1>
        <button type="button" className="btn-primary" onClick={() => setAddModalOpen(true)}>
          목표 추가
        </button>
      </header>
      {!isLoading && summary.count > 0 && (
        <p className="page-summary">
          목표 <strong>{summary.count}개</strong>에 모두 <strong>{won(summary.saved)}</strong>을 모았어요.
          {summary.done > 0 && (
            <>
              {" "}
              그중 <strong>{summary.done}개</strong>는 목표를 채웠어요.
            </>
          )}
        </p>
      )}
      <Modal
        open={addModalOpen || editingGoal != null}
        onClose={() => {
          setAddModalOpen(false);
          setEditingGoal(null);
        }}
        title={editingGoal ? "목표 수정" : "목표 추가"}
      >
        <SavingsGoalForm
          key={editingGoal?.id ?? "new"}
          initialData={editingGoal ?? undefined}
          onSuccess={() => {
            setAddModalOpen(false);
            setEditingGoal(null);
          }}
        />
      </Modal>
      {isLoading ? (
        <TableSkeleton rows={6} cols={6} />
      ) : (
        <Table<SavingsGoal>
          columns={columns}
          data={goals}
          getRowKey={(row) => row.id}
          emptyMessage="아직 저축 목표가 없어요. 목표 추가로 모을 금액과 날짜를 정해 보세요."
        />
      )}
    </div>
  );
}
