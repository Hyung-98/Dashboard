import { useState, useMemo } from "react";
import { toLocalDateKey } from "@/lib/date";
import { useBudgets, useExpenses, useDeleteBudget } from "@/api/hooks";
import { Table, TableSkeleton, Modal, Meter } from "@/components/ui";
import { won } from "@/lib/format";
import { BudgetForm } from "@/components/forms";
import type { Column } from "@/components/ui";
import type { BudgetWithCategory } from "@/types/domain";
import { getBudgetAlertEnabled } from "@/lib/settings";
import { DEFAULT_EXPENSE_FILTERS } from "@/types/filters";

type BudgetRow = BudgetWithCategory & { spent: number; remaining: number; usagePercent: number };

function isExpenseInBudgetPeriod(occurredAt: string, periodStart: string, period: "monthly" | "yearly"): boolean {
  if (period === "monthly") {
    return occurredAt.slice(0, 7) === periodStart.slice(0, 7);
  }
  return occurredAt.slice(0, 4) === periodStart.slice(0, 4);
}

export function Budgets() {
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [editingBudget, setEditingBudget] = useState<BudgetWithCategory | null>(null);
  const { data: budgets = [], isLoading, isError, error } = useBudgets();
  const deleteBudget = useDeleteBudget();
  const expenseFilters = useMemo(
    () => ({
      ...DEFAULT_EXPENSE_FILTERS,
      from: toLocalDateKey(new Date(new Date().setFullYear(new Date().getFullYear() - 1))),
      to: toLocalDateKey(new Date()),
    }),
    []
  );
  const { data: expenses = [] } = useExpenses(expenseFilters);

  const budgetsWithSpent: BudgetRow[] = useMemo(() => {
    return budgets.map((b) => {
      const spent = expenses
        .filter((e) => e.budget_id === b.id && isExpenseInBudgetPeriod(e.occurred_at, b.period_start, b.period))
        .reduce((sum, e) => sum + Number(e.amount), 0);
      const remaining = Number(b.amount) - spent;
      const usagePercent = Number(b.amount) > 0 ? (spent / Number(b.amount)) * 100 : 0;
      return { ...b, spent, remaining, usagePercent };
    });
  }, [budgets, expenses]);

  const columns: Column<BudgetRow>[] = [
    {
      key: "period_start",
      header: "기간 시작",
      render: (row) => row.period_start,
    },
    {
      key: "category",
      header: "카테고리",
      render: (row) => row.categories?.name ?? "-",
    },
    {
      key: "period",
      header: "주기",
      render: (row) => (row.period === "monthly" ? "월" : "년"),
    },
    {
      key: "amount",
      header: "예산 금액",
      align: "right",
      render: (row) => won(Number(row.amount)),
    },
    {
      key: "spent",
      header: "사용액",
      align: "right",
      render: (row) => won(row.spent),
    },
    {
      key: "remaining",
      header: "남은 금액",
      align: "right",
      render: (row) =>
        row.remaining >= 0 ? won(row.remaining) : <span className="text-trend-down">{won(-row.remaining)} 초과</span>,
    },
    {
      key: "usagePercent",
      header: "사용률",
      render: (row) => (
        <Meter kind="usage" percent={row.usagePercent} label={`${row.categories?.name ?? "예산"} 사용률`} />
      ),
    },
    {
      key: "actions",
      header: "작업",
      render: (row) => (
        <span onClick={(e) => e.stopPropagation()}>
          <button type="button" className="btn-edit" onClick={() => setEditingBudget(row)}>
            수정
          </button>
          <button
            type="button"
            className="btn-danger"
            onClick={() => {
              if (window.confirm("이 예산을 삭제할까요?")) deleteBudget.mutate(row.id);
            }}
          >
            삭제
          </button>
        </span>
      ),
    },
  ];

  const overrunCount = useMemo(
    () => budgetsWithSpent.filter((b) => b.usagePercent > 100).length,
    [budgetsWithSpent]
  );

  // 이번 달 월 예산만 묶어 첫 줄 문장으로 보여 준다
  const thisMonth = useMemo(() => {
    const ym = toLocalDateKey(new Date()).slice(0, 7);
    const rows = budgetsWithSpent.filter((b) => b.period === "monthly" && b.period_start.slice(0, 7) === ym);
    const budget = rows.reduce((s, b) => s + Number(b.amount), 0);
    const spent = rows.reduce((s, b) => s + b.spent, 0);
    return { count: rows.length, budget, spent };
  }, [budgetsWithSpent]);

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
        <h1>예산</h1>
        <button type="button" className="btn-primary" onClick={() => setAddModalOpen(true)}>
          예산 추가
        </button>
      </header>
      {getBudgetAlertEnabled() && overrunCount > 0 && (
        <div className="budget-overrun-alert" role="alert">
          예산을 넘은 항목이 {overrunCount}개 있어요.
        </div>
      )}
      {!isLoading && thisMonth.count > 0 && (
        <p className="page-summary">
          이번 달 예산 <strong>{won(thisMonth.budget)}</strong> 중 <strong>{won(thisMonth.spent)}</strong>을 썼어요.{" "}
          {thisMonth.spent <= thisMonth.budget ? (
            <>
              <strong>{won(thisMonth.budget - thisMonth.spent)}</strong> 남았어요.
            </>
          ) : (
            <>
              <strong className="is-minus">{won(thisMonth.spent - thisMonth.budget)}</strong> 넘었어요.
            </>
          )}
        </p>
      )}
      <Modal
        open={addModalOpen || editingBudget != null}
        onClose={() => {
          setAddModalOpen(false);
          setEditingBudget(null);
        }}
        title={editingBudget ? "예산 수정" : "예산 추가"}
      >
        <BudgetForm
          key={editingBudget?.id ?? "new"}
          initialData={editingBudget ?? undefined}
          onSuccess={() => {
            setAddModalOpen(false);
            setEditingBudget(null);
          }}
        />
      </Modal>
      {isLoading ? (
        <TableSkeleton rows={6} cols={8} />
      ) : (
        <Table<BudgetRow>
          columns={columns}
          data={budgetsWithSpent}
          getRowKey={(row) => row.id}
          emptyMessage="아직 예산이 없어요. 예산 추가로 이번 달 한도를 정해 보세요."
        />
      )}
    </div>
  );
}
