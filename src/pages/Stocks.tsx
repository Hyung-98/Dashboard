import { useState, useMemo } from "react";
import {
  useStockHoldings,
  useStockPrices,
  useDeleteStockHolding,
  useStockTransactions,
  useDeleteStockTransaction,
} from "@/api/hooks";
import { marketCurrency } from "@/api/stockPrice";
import { formatStockMoney, valuateHolding, type HoldingValuation } from "@/lib/stockValuation";
import type { StockTransaction } from "@/api/stockTransactions";
import { Table, TableSkeleton, Modal } from "@/components/ui";
import { StockForm, StockTransactionForm } from "@/components/forms";
import { PortfolioAllocationCharts } from "@/components/PortfolioAllocationCharts";
import type { Column } from "@/components/ui";
import type { StockHolding } from "@/types/domain";

/** 정렬 비교용 값 반환. 금액 비교는 통화가 섞이지 않도록 원화 환산값 기준. */
function getSortValue(sortKey: string, row: StockHolding, v: HoldingValuation, totalValueKRW: number): string | number {
  switch (sortKey) {
    case "name":
      return (row.name?.trim() || row.symbol) ?? "";
    case "market":
      return row.market ?? "";
    case "quantity":
      return Number(row.quantity);
    case "average_buy_price":
      return Number(row.average_buy_price);
    case "current_price":
      return v.currentPrice ?? 0;
    case "market_value":
      return v.marketValueKRW ?? 0;
    case "pnl":
      return v.profitPct ?? 0;
    case "percentage":
      return totalValueKRW > 0 && v.marketValueKRW != null ? (v.marketValueKRW / totalValueKRW) * 100 : 0;
    default:
      return ((row as unknown as Record<string, unknown>)[sortKey] as string | number) ?? "";
  }
}

export function Stocks() {
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [editingHolding, setEditingHolding] = useState<StockHolding | null>(null);
  const [txModalOpen, setTxModalOpen] = useState(false);
  const { data: holdings = [], isLoading, isError, error } = useStockHoldings();
  const { data: quotes = {}, isLoading: pricesLoading } = useStockPrices(holdings);
  const { data: transactions = [], isLoading: txLoading } = useStockTransactions();
  const deleteStockHolding = useDeleteStockHolding();
  const deleteStockTransaction = useDeleteStockTransaction();
  const [sortKey, setSortKey] = useState<string | null>("name");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");

  const valuations = useMemo(
    () => new Map(holdings.map((h) => [h.id, valuateHolding(h, quotes)])),
    [holdings, quotes]
  );
  const totalValueKRW = useMemo(() => {
    let sum = 0;
    for (const v of valuations.values()) sum += v.marketValueKRW ?? 0;
    return sum;
  }, [valuations]);

  const missingFxCount = useMemo(() => {
    let n = 0;
    for (const v of valuations.values()) if (v.currentPrice != null && v.marketValueKRW == null) n += 1;
    return n;
  }, [valuations]);

  const columns: Column<StockHolding>[] = useMemo(
    () => [
      {
        key: "name",
        header: "종목",
        sortable: true,
        render: (row) => (row.name?.trim() ? `${row.name} (${row.symbol})` : row.symbol),
      },
      {
        key: "market",
        header: "시장",
        sortable: true,
        render: (row) => row.market,
      },
      {
        key: "quantity",
        header: "수량",
        sortable: true,
        render: (row) => row.quantity.toLocaleString(undefined, { maximumFractionDigits: 2 }),
      },
      {
        key: "average_buy_price",
        header: "평균 매수가",
        sortable: true,
        render: (row) => formatStockMoney(Number(row.average_buy_price), marketCurrency(row.market)),
      },
      {
        key: "current_price",
        header: "현재가",
        sortable: true,
        render: (row) => {
          if (pricesLoading) return "…";
          const v = valuations.get(row.id);
          if (v?.currentPrice == null) return "-";
          return formatStockMoney(v.currentPrice, v.currency);
        },
      },
      {
        key: "market_value",
        header: "평가금액",
        sortable: true,
        render: (row) => {
          const v = valuations.get(row.id);
          if (v?.marketValue == null) return "-";
          const main = formatStockMoney(v.marketValue, v.currency);
          if (v.currency === "KRW" || v.marketValueKRW == null) return main;
          return (
            <span>
              {main}
              <br />
              <small style={{ color: "var(--color-text-secondary)" }}>≈ {formatStockMoney(Math.round(v.marketValueKRW), "KRW")}</small>
            </span>
          );
        },
      },
      {
        key: "pnl",
        header: "손익",
        sortable: true,
        render: (row) => {
          const v = valuations.get(row.id);
          if (v?.profit == null) return "-";
          const sign = v.profit >= 0 ? "" : "-";
          const amountStr = formatStockMoney(Math.abs(v.profit), v.currency);
          const pct = v.profitPct ?? 0;
          return (
            <span className={v.profit >= 0 ? "text-trend-up" : "text-trend-down"}>
              {sign}
              {amountStr} ({pct >= 0 ? "+" : ""}
              {pct.toFixed(1)}%)
            </span>
          );
        },
      },
      {
        key: "percentage",
        header: "비중",
        sortable: true,
        render: (row) => {
          const v = valuations.get(row.id);
          if (v?.marketValueKRW == null || totalValueKRW === 0) return "-";
          return `${((v.marketValueKRW / totalValueKRW) * 100).toFixed(2)}%`;
        },
      },
      {
        key: "actions",
        header: "작업",
        render: (row) => (
          <span onClick={(e) => e.stopPropagation()}>
            <button type="button" className="btn-edit" onClick={() => setEditingHolding(row)}>
              수정
            </button>
            <button
              type="button"
              className="btn-danger"
              onClick={() => {
                if (window.confirm("이 종목을 삭제할까요?")) deleteStockHolding.mutate(row.id);
              }}
            >
              삭제
            </button>
          </span>
        ),
      },
    ],
    [valuations, totalValueKRW, pricesLoading, deleteStockHolding]
  );

  const sortedHoldings = useMemo(() => {
    if (!sortKey) return holdings;
    const sorted = [...holdings].sort((a, b) => {
      const aVal = getSortValue(sortKey, a, valuations.get(a.id)!, totalValueKRW);
      const bVal = getSortValue(sortKey, b, valuations.get(b.id)!, totalValueKRW);
      if (typeof aVal === "number" && typeof bVal === "number") {
        return sortDirection === "asc" ? aVal - bVal : bVal - aVal;
      }
      const aStr = String(aVal ?? "");
      const bStr = String(bVal ?? "");
      return sortDirection === "asc" ? aStr.localeCompare(bStr) : bStr.localeCompare(aStr);
    });
    return sorted;
  }, [holdings, sortKey, sortDirection, valuations, totalValueKRW]);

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
    <div className="stocks-page">
      <header className="page-header">
        <h1>주식</h1>
        <button type="button" className="btn-primary" onClick={() => setAddModalOpen(true)}>
          종목 추가
        </button>
      </header>
      <Modal
        open={addModalOpen || editingHolding != null}
        onClose={() => {
          setAddModalOpen(false);
          setEditingHolding(null);
        }}
        title={editingHolding ? "종목 수정" : "종목 추가"}
      >
        <StockForm
          key={editingHolding?.id ?? "new"}
          initialData={editingHolding ?? undefined}
          onSuccess={() => {
            setAddModalOpen(false);
            setEditingHolding(null);
          }}
        />
      </Modal>
      <PortfolioAllocationCharts
        holdings={holdings}
        quotes={quotes}
        pricesLoading={pricesLoading}
      />
      {isLoading ? (
        <TableSkeleton rows={6} cols={8} />
      ) : (
        <Table<StockHolding>
          columns={columns}
          data={sortedHoldings}
          getRowKey={(row) => row.id}
          emptyMessage="등록된 주식이 없습니다. 종목 추가로 보유 종목을 등록하세요."
          sortKey={sortKey}
          sortDirection={sortDirection}
          onSort={handleSort}
        />
      )}

      {!pricesLoading && missingFxCount > 0 && (
        <p role="note" style={{ marginTop: "0.5rem", fontSize: "0.8125rem", color: "var(--color-text-secondary)" }}>
          해외 종목 {missingFxCount}개는 환율 정보를 받지 못해 원화 합계·비중 계산에서 제외되었습니다.
        </p>
      )}

      <section style={{ marginTop: "2rem" }} aria-label="거래 내역">
        <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.75rem" }}>
          <h2 style={{ fontSize: "1.125rem", margin: 0 }}>거래 내역</h2>
          <button type="button" className="btn-secondary" onClick={() => setTxModalOpen(true)}>
            거래 추가
          </button>
        </header>
        <Modal
          open={txModalOpen}
          onClose={() => setTxModalOpen(false)}
          title="거래 추가"
        >
          <StockTransactionForm
            onSuccess={() => setTxModalOpen(false)}
          />
        </Modal>
        {txLoading ? (
          <TableSkeleton rows={5} cols={6} />
        ) : (
          <Table<StockTransaction>
            columns={[
              { key: "occurred_at", header: "날짜", render: (row) => row.occurred_at },
              { key: "symbol", header: "종목", render: (row) => row.symbol },
              { key: "market", header: "시장", render: (row) => row.market },
              {
                key: "side",
                header: "매수/매도",
                render: (row) => (row.side === "buy" ? "매수" : "매도"),
              },
              {
                key: "quantity",
                header: "수량",
                render: (row) => row.quantity.toLocaleString(undefined, { maximumFractionDigits: 2 }),
              },
              {
                key: "price",
                header: "단가",
                render: (row) => formatStockMoney(Number(row.price), marketCurrency(row.market)),
              },
              {
                key: "memo",
                header: "메모",
                render: (row) => row.memo ?? "-",
              },
              {
                key: "actions",
                header: "작업",
                render: (row) => (
                  <span onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      className="btn-danger"
                      onClick={() => {
                        if (window.confirm("이 거래를 삭제할까요?")) deleteStockTransaction.mutate(row.id);
                      }}
                    >
                      삭제
                    </button>
                  </span>
                ),
              },
            ]}
            data={transactions}
            getRowKey={(row) => row.id}
            emptyMessage="등록된 거래 내역이 없습니다."
          />
        )}
      </section>
    </div>
  );
}
