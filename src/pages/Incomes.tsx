import { useState, useMemo } from "react";
import { useIncomeFilters } from "@/hooks/useIncomeFilters";
import { useAssets, useIncomes, useCategories, useDeleteIncome } from "@/api/hooks";
import { assetKindOf } from "@/lib/assetBalance";
import { downloadIncomesCsv } from "@/lib/csvExport";
import type { SelectOption } from "@/components/ui";
import { Table, Select, DateRangePicker, TableSkeleton, Modal } from "@/components/ui";
import { IncomeForm } from "@/components/forms";
import type { Column } from "@/components/ui";
import { periodPhrase, won } from "@/lib/format";
import type { IncomeWithCategory } from "@/types/domain";

export function Incomes() {
  const [filters, setFilters] = useIncomeFilters();
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [editingIncome, setEditingIncome] = useState<IncomeWithCategory | null>(null);
  const [sortKey, setSortKey] = useState<string | null>("occurred_at");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("desc");
  const { data: incomes = [], isLoading, isError, error } = useIncomes(filters);
  const { data: categories = [] } = useCategories();
  const deleteIncome = useDeleteIncome();
  const { data: assets = [] } = useAssets();
  // 계좌 자산이 있을 때만 입금 계좌 열을 보여 준다
  const showAccount = assets.some((a) => assetKindOf(a) === "account" || assetKindOf(a) === "savings");
  const assetNames = useMemo(() => new Map(assets.map((a) => [a.id, a.name])), [assets]);

  const columns: Column<IncomeWithCategory>[] = [
    {
      key: "occurred_at",
      header: "날짜",
      sortable: true,
      render: (row) => <span className="cell-muted">{row.occurred_at}</span>,
    },
    {
      key: "category",
      header: "카테고리",
      render: (row) => row.categories?.name ?? "-",
    },
    {
      key: "amount",
      header: "금액",
      sortable: true,
      align: "right",
      render: (row) => won(Number(row.amount)),
    },
    {
      key: "memo",
      wrap: true,
      header: "메모",
      render: (row) => row.memo || <span className="cell-muted">-</span>,
    },
    ...(showAccount
      ? [
          {
            key: "asset",
            header: "입금 계좌",
            render: (row: IncomeWithCategory) =>
              (row.asset_id && assetNames.get(row.asset_id)) || <span className="cell-muted">-</span>,
          },
        ]
      : []),
    {
      key: "recurrence",
      header: "반복 / 다음일",
      render: (row) => {
        const freq = row.recurrence_frequency;
        const next = row.next_occurrence;
        if (!freq || freq === "none") return "-";
        const label = freq === "weekly" ? "매주" : "매월";
        return next ? `${label} (다음: ${next})` : label;
      },
    },
    {
      key: "actions",
      header: "작업",
      render: (row) => (
        <span onClick={(e) => e.stopPropagation()}>
          <button type="button" className="btn-edit" onClick={() => setEditingIncome(row)}>
            수정
          </button>
          <button
            type="button"
            className="btn-danger"
            onClick={() => {
              if (window.confirm("이 수입을 삭제할까요?")) deleteIncome.mutate(row.id);
            }}
          >
            삭제
          </button>
        </span>
      ),
    },
  ];

  const categoryOptions: SelectOption[] = categories
    .filter((c) => c.type === "income")
    .map((c) => ({ value: c.id, label: c.name }));

  const sortedIncomes = useMemo(() => {
    if (!sortKey) return incomes;
    const sorted = [...incomes].sort((a, b) => {
      let aVal: string | number = (a as unknown as Record<string, unknown>)[sortKey] as string | number;
      let bVal: string | number = (b as unknown as Record<string, unknown>)[sortKey] as string | number;
      if (sortKey === "category") {
        aVal = a.categories?.name ?? "";
        bVal = b.categories?.name ?? "";
      }
      if (typeof aVal === "number" && typeof bVal === "number") {
        return sortDirection === "asc" ? aVal - bVal : bVal - aVal;
      }
      const aStr = String(aVal ?? "");
      const bStr = String(bVal ?? "");
      return sortDirection === "asc" ? aStr.localeCompare(bStr) : bStr.localeCompare(aStr);
    });
    return sorted;
  }, [incomes, sortKey, sortDirection]);

  const handleSort = (key: string) => {
    if (sortKey === key) {
      setSortDirection((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDirection("asc");
    }
  };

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
        <h1>수입 목록</h1>
        <div className="page-header-actions">
          <button
            type="button"
            className="btn-secondary"
            onClick={() => downloadIncomesCsv(sortedIncomes)}
            disabled={sortedIncomes.length === 0}
            aria-label="수입 목록 CSV 내보내기"
          >
            내보내기
          </button>
          <button type="button" className="btn-primary" onClick={() => setAddModalOpen(true)}>
            수입 추가
          </button>
        </div>
      </header>
      {!isLoading && (
        <p className="page-summary" aria-live="polite">
          {periodPhrase(filters.from, filters.to)} 수입 <strong>{sortedIncomes.length.toLocaleString("ko-KR")}건</strong>, 모두{" "}
          <strong>{won(sortedIncomes.reduce((sum, r) => sum + Number(r.amount), 0))}</strong>을 받았어요.
          {(filters.categoryId || filters.query || filters.minAmount != null || filters.maxAmount != null) && (
            <span className="page-summary-note">카테고리·메모·금액 조건에 맞는 기록만 더했어요.</span>
          )}
        </p>
      )}
      <Modal
        open={addModalOpen || editingIncome != null}
        onClose={() => {
          setAddModalOpen(false);
          setEditingIncome(null);
        }}
        title={editingIncome ? "수입 수정" : "수입 추가"}
      >
        <IncomeForm
          key={editingIncome?.id ?? "new"}
          initialData={editingIncome ?? undefined}
          onSuccess={() => {
            setAddModalOpen(false);
            setEditingIncome(null);
          }}
        />
      </Modal>
      <div className="filter-row">
        <DateRangePicker from={filters.from} to={filters.to} onChange={(from, to) => setFilters({ from, to })} />
        <Select
          options={categoryOptions}
          value={filters.categoryId}
          onChange={(value) => setFilters({ categoryId: value })}
          placeholder="카테고리"
        />
        <input
          type="search"
          className="input-text filter-input"
          placeholder="메모 검색"
          value={filters.query ?? ""}
          onChange={(e) => setFilters({ query: e.target.value.trim() || null })}
          aria-label="메모 검색"
        />
        <div className="filter-group">
          <input
            type="number"
            className="input-number filter-input"
            placeholder="최소 금액"
            value={filters.minAmount ?? ""}
            onChange={(e) => {
              const v = e.target.value;
              setFilters({ minAmount: v === "" ? null : Number(v) });
            }}
            aria-label="최소 금액"
          />
          <span className="date-range-sep" aria-hidden="true">~</span>
          <input
            type="number"
            className="input-number filter-input"
            placeholder="최대 금액"
            value={filters.maxAmount ?? ""}
            onChange={(e) => {
              const v = e.target.value;
              setFilters({ maxAmount: v === "" ? null : Number(v) });
            }}
            aria-label="최대 금액"
          />
        </div>
      </div>
      {isLoading ? (
        <TableSkeleton rows={8} cols={5} />
      ) : (
        <Table<IncomeWithCategory>
          columns={columns}
          data={sortedIncomes}
          getRowKey={(row) => row.id}
          emptyMessage="조건에 맞는 수입이 없어요. 기간이나 조건을 넓혀 보세요."
          sortKey={sortKey}
          sortDirection={sortDirection}
          onSort={handleSort}
        />
      )}
    </div>
  );
}
