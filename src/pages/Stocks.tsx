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
import { signedWon, toneClass, won } from "@/lib/format";
import { BrokerSyncPanel } from "@/components/BrokerSyncPanel";
import { BROKER_LABEL, duplicatedSymbols } from "@/lib/brokerSync";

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

export interface StocksProps {
  /** 자산 화면의 투자 탭 안에 들어갈 때: 페이지 제목(h1) 대신 소제목을 쓴다 */
  embedded?: boolean;
}

export function Stocks({ embedded = false }: StocksProps = {}) {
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
        wrap: true,
        header: "종목",
        sortable: true,
        render: (row) => (
          <span>
            {row.name?.trim() ? `${row.name} (${row.symbol})` : row.symbol}
            {row.source && row.source !== "manual" && (
              <span className="tag-source" title={`${BROKER_LABEL[row.source]} 계좌 ${row.broker_account ?? ""}에서 가져옴`}>
                {BROKER_LABEL[row.source]}
              </span>
            )}
          </span>
        ),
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
        align: "right",
        render: (row) => row.quantity.toLocaleString(undefined, { maximumFractionDigits: 2 }),
      },
      {
        key: "average_buy_price",
        header: "평균 매수가",
        sortable: true,
        align: "right",
        render: (row) => formatStockMoney(Number(row.average_buy_price), marketCurrency(row.market)),
      },
      {
        key: "current_price",
        header: "현재가",
        sortable: true,
        align: "right",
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
        align: "right",
        render: (row) => {
          const v = valuations.get(row.id);
          if (v?.marketValue == null) return "-";
          const main = formatStockMoney(v.marketValue, v.currency);
          if (v.currency === "KRW" || v.marketValueKRW == null) return main;
          return (
            <span>
              {main}
              <br />
              <small className="cell-muted">≈ {formatStockMoney(Math.round(v.marketValueKRW), "KRW")}</small>
            </span>
          );
        },
      },
      {
        key: "pnl",
        header: "손익",
        sortable: true,
        align: "right",
        render: (row) => {
          const v = valuations.get(row.id);
          if (v?.profit == null) return "-";
          const sign = v.profit > 0 ? "+" : v.profit < 0 ? "−" : "";
          const amountStr = formatStockMoney(Math.abs(v.profit), v.currency);
          const pct = v.profitPct ?? 0;
          const tone = v.profit > 0 ? "text-trend-up" : v.profit < 0 ? "text-trend-down" : undefined;
          return (
            <span className={tone}>
              {sign}
              {amountStr}
              <br />
              <small>
                {pct > 0 ? "+" : pct < 0 ? "−" : ""}
                {Math.abs(pct).toFixed(1)}%
              </small>
            </span>
          );
        },
      },
      {
        key: "percentage",
        header: "비중",
        sortable: true,
        align: "right",
        render: (row) => {
          const v = valuations.get(row.id);
          if (v?.marketValueKRW == null || totalValueKRW === 0) return "-";
          return `${((v.marketValueKRW / totalValueKRW) * 100).toFixed(2)}%`;
        },
      },
      {
        key: "actions",
        header: "작업",
        render: (row) =>
          row.source && row.source !== "manual" ? (
            // 증권사에서 가져온 종목은 다음 동기화 때 덮어써지므로 여기서 고치지 않는다
            <span className="cell-muted">{BROKER_LABEL[row.source]}에서 가져옴</span>
          ) : (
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

  // 직접 입력한 종목과 증권사에서 가져온 종목이 겹치면 두 번 더해지므로 알린다 (자동으로 지우지 않는다)
  const duplicates = useMemo(() => duplicatedSymbols(holdings), [holdings]);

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
  // 원화로 환산 가능한 종목만 더한 평가금액·손익
  const portfolio = useMemo(() => {
    let value = 0;
    let profit = 0;
    for (const v of valuations.values()) {
      if (v.marketValueKRW == null || v.profitKRW == null) continue;
      value += v.marketValueKRW;
      profit += v.profitKRW;
    }
    const cost = value - profit;
    return { value, profit, pct: cost > 0 ? (profit / cost) * 100 : 0 };
  }, [valuations]);

  if (isError) {
    return (
      <div className="error-alert" role="alert">
        <p>오류: {error?.message ?? "데이터를 불러오지 못했습니다."}</p>
      </div>
    );
  }

  return (
    <div className="stocks-page">
      <header className={embedded ? "section-head" : "page-header"}>
        {embedded ? <h2>보유 주식</h2> : <h1>주식</h1>}
        <button type="button" className="btn-primary" onClick={() => setAddModalOpen(true)}>
          종목 추가
        </button>
      </header>
      {!isLoading && !pricesLoading && portfolio.value > 0 && (
        <p className="page-summary">
          보유 주식은 지금 <strong>{won(portfolio.value)}</strong>이에요. 산 금액보다{" "}
          <strong className={toneClass(portfolio.profit)}>
            {signedWon(portfolio.profit)} ({portfolio.pct > 0 ? "+" : portfolio.pct < 0 ? "−" : ""}
            {Math.abs(portfolio.pct).toFixed(1)}%)
          </strong>{" "}
          {portfolio.profit > 0 ? "올랐어요." : portfolio.profit < 0 ? "내렸어요." : "그대로예요."}
          <span className="page-summary-note">해외 종목은 오늘 환율로 원화로 바꿔 더했어요.</span>
        </p>
      )}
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
      <BrokerSyncPanel />
      {duplicates.length > 0 && (
        <p className="form-hint tag-warning" role="note">
          {duplicates.join(", ")}은 직접 입력한 종목과 증권사에서 가져온 종목이 둘 다 있어요. 두 번 더해지니 직접 입력한 쪽을
          지워 주세요.
        </p>
      )}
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
          emptyMessage="아직 보유 종목이 없어요. 종목 추가로 등록해 보세요."
          sortKey={sortKey}
          sortDirection={sortDirection}
          onSort={handleSort}
        />
      )}

      {!pricesLoading && missingFxCount > 0 && (
        <p role="note" className="form-hint">
          해외 종목 {missingFxCount}개는 환율 정보를 받지 못해 원화 합계·비중 계산에서 제외되었습니다.
        </p>
      )}

      <section aria-labelledby="stock-tx-title">
        <header className="section-head">
          <h2 id="stock-tx-title">거래 내역</h2>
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
              { key: "occurred_at", header: "날짜", render: (row) => <span className="cell-muted">{row.occurred_at}</span> },
              { key: "symbol", header: "종목", render: (row) => row.symbol },
              { key: "market", header: "시장", render: (row) => row.market },
              {
                key: "side",
                header: "매수/매도",
                // 국내 관례: 매수 빨강, 매도 파랑
                render: (row) =>
                  row.side === "buy" ? <span className="text-trend-up">매수</span> : <span className="text-trend-down">매도</span>,
              },
              {
                key: "quantity",
                header: "수량",
                align: "right",
                render: (row) => row.quantity.toLocaleString(undefined, { maximumFractionDigits: 2 }),
              },
              {
                key: "price",
                header: "단가",
                align: "right",
                render: (row) => formatStockMoney(Number(row.price), marketCurrency(row.market)),
              },
              {
                key: "memo",
                wrap: true,
                header: "메모",
                render: (row) => row.memo || <span className="cell-muted">-</span>,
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
            emptyMessage="아직 거래 내역이 없어요. 거래 추가로 매수·매도를 기록해 보세요."
          />
        )}
      </section>
    </div>
  );
}
