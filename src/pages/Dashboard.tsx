import { useCallback, useEffect, useMemo, useState } from "react";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  useSortable,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import ReactECharts from "echarts-for-react";
import type { EChartsOption } from "echarts";
import {
  useExpenses,
  useIncomes,
  useBudgets,
  useAssets,
  useAssetBalances,
  useStockHoldings,
  useStockPrices,
  useSavingsGoals,
} from "@/api/hooks";
import { assetCompositionByCategory, assetKindOf, balanceMap, goalProgress, moneySummary } from "@/lib/assetBalance";
import { totalMarketValueKRW, unvaluedHoldingCount } from "@/lib/stockValuation";
import { useTheme } from "@/contexts/ThemeContext";
import { CardSkeleton, DateRangePicker, Select, type SelectOption } from "@/components/ui";
import { getBudgetAlertEnabled, getDefaultChartPeriod } from "@/lib/settings";
import { DEFAULT_EXPENSE_FILTERS, DEFAULT_INCOME_FILTERS } from "@/types/filters";
import { MonthLedger } from "@/components/dashboard/MonthLedger";
import { monthStartKey, toLocalDateKey, weekStartKey } from "@/lib/date";
import { getLedgerPalette, signedWon, won, type LedgerPalette } from "@/components/dashboard/ledgerPalette";

export type ChartPeriod = "daily" | "weekly" | "monthly" | "yearly";

function getDefaultChartDateRange(): { from: string; to: string } {
  const to = new Date();
  const from = new Date();
  from.setMonth(from.getMonth() - 12);
  return { from: toLocalDateKey(from), to: toLocalDateKey(to) };
}

function aggregateByPeriod<T extends { occurred_at: string; amount: number }>(
  items: T[],
  period: ChartPeriod
): { name: string; value: number }[] {
  const bucket: Record<string, number> = {};
  for (const item of items) {
    const key =
      period === "daily"
        ? item.occurred_at.slice(0, 10)
        : period === "weekly"
        ? weekStartKey(item.occurred_at)
        : period === "monthly"
        ? item.occurred_at.slice(0, 7)
        : item.occurred_at.slice(0, 4);
    bucket[key] = (bucket[key] ?? 0) + Number(item.amount);
  }
  return Object.entries(bucket)
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

const SUMMARY_IDS = ["expense", "budget", "income", "asset", "spendable", "saved", "stock", "net"] as const;
const CHART_IDS = ["line", "pie", "lineIncome", "pieIncome", "barBudget", "pieAsset"] as const;

const CHART_PERIOD_LABELS: Record<ChartPeriod, string> = {
  daily: "일별",
  weekly: "주별",
  monthly: "월별",
  yearly: "연별",
};
const STORAGE_SUMMARY = "dashboard-summary-order";
const STORAGE_CHART = "dashboard-chart-order";
const STORAGE_HIDDEN_SUMMARY = "dashboard-hidden-summary";
const STORAGE_HIDDEN_CHART = "dashboard-hidden-chart";

const SUMMARY_LABELS: Record<string, string> = {
  expense: "이번 달 지출",
  budget: "예산 합계",
  income: "이번 달 수입",
  // id는 저장된 순서·숨김 설정을 지키려고 그대로 둔다
  asset: "순자산",
  spendable: "쓸 수 있는 돈",
  saved: "모은 돈",
  stock: "주식 평가",
  net: "이번 달 남은 돈",
};
const CHART_TITLES: Record<string, string> = {
  line: "지출 추이",
  pie: "이번 달 지출 카테고리",
  lineIncome: "수입 추이",
  pieIncome: "이번 달 수입 카테고리",
  barBudget: "예산 대비 사용액",
  pieAsset: "자산 구성",
};

function loadOrder<T extends string>(key: string, defaultOrder: readonly T[]): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [...defaultOrder];
    const parsed = JSON.parse(raw) as string[];
    const seen = new Set<T>();
    const result: T[] = [];
    for (const id of parsed) {
      if (defaultOrder.includes(id as T) && !seen.has(id as T)) {
        seen.add(id as T);
        result.push(id as T);
      }
    }
    for (const id of defaultOrder) {
      if (!seen.has(id)) result.push(id);
    }
    return result;
  } catch {
    return [...defaultOrder];
  }
}

function saveOrder(key: string, order: string[]) {
  localStorage.setItem(key, JSON.stringify(order));
}

function loadHidden(key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as string[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveHidden(key: string, ids: string[]) {
  localStorage.setItem(key, JSON.stringify(ids));
}

function DragHandle() {
  return (
    <svg className="ledger-drag-handle" width="10" height="16" viewBox="0 0 10 16" aria-hidden>
      {[3, 8, 13].map((y) => (
        <g key={y}>
          <circle cx="2.5" cy={y} r="1.25" />
          <circle cx="7.5" cy={y} r="1.25" />
        </g>
      ))}
    </svg>
  );
}

function HideButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className="dashboard-widget-hide-btn"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      aria-label={`${label} 숨기기`}
      title="숨기기"
    >
      숨기기
    </button>
  );
}

function SortableSummaryCard({
  id,
  label,
  value,
  tone,
  onHide,
}: {
  id: string;
  label: string;
  value: string;
  tone?: "plus" | "minus";
  onHide?: (id: string) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: `summary-${id}`,
  });
  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
  };
  return (
    <div
      ref={setNodeRef}
      className={`dashboard-kpi-card${isDragging ? " is-dragging" : ""}`}
      style={style}
      {...attributes}
      {...listeners}
    >
      <DragHandle />
      <div className="kpi-label">{label}</div>
      <div className={`kpi-value${tone ? ` is-${tone}` : ""}`}>{value}</div>
      {onHide && <HideButton label={label} onClick={() => onHide(id)} />}
    </div>
  );
}

function EmptyChart({ children = "아직 기록이 없어요" }: { children?: React.ReactNode }) {
  return <div className="dashboard-chart-empty">{children}</div>;
}

function SortableChartCard({
  id,
  title,
  children,
  onHide,
}: {
  id: string;
  title: string;
  children: React.ReactNode;
  onHide?: (id: string) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: `chart-${id}`,
  });
  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
  };
  return (
    <div
      ref={setNodeRef}
      className={`dashboard-chart-card${isDragging ? " is-dragging" : ""}`}
      style={style}
      {...attributes}
      {...listeners}
    >
      <div className="chart-head">
        <DragHandle />
        <h3 className="chart-title">{title}</h3>
        {onHide && <HideButton label={title} onClick={() => onHide(id)} />}
      </div>
      {children}
    </div>
  );
}

/** 카테고리 구성: 파이 대신 큰 순서대로 정렬한 가로 막대 (한 가지 색). */
function rankedBarOption(
  data: { name: string; value: number }[],
  color: string,
  p: LedgerPalette
): { option: EChartsOption; height: number } {
  const sorted = [...data].sort((a, b) => b.value - a.value);
  const top = sorted.slice(0, 7);
  const rest = sorted.slice(7).reduce((s, d) => s + d.value, 0);
  if (rest > 0) top.push({ name: "그 외", value: rest });
  const total = sorted.reduce((s, d) => s + d.value, 0) || 1;
  const rows = [...top].reverse();
  return {
    height: Math.max(96, rows.length * 34 + 16),
    option: {
      grid: { top: 4, right: 112, bottom: 4, left: 4, containLabel: true },
      tooltip: {
        trigger: "item",
        backgroundColor: p.surface,
        borderColor: p.rule,
        textStyle: { color: p.ink, fontSize: 12 },
        formatter: (params: unknown) => {
          const it = params as { name: string; value: number };
          return `${it.name}<br/>${won(it.value)} (${((it.value / total) * 100).toFixed(1)}%)`;
        },
      },
      xAxis: { type: "value", show: false },
      yAxis: {
        type: "category",
        data: rows.map((d) => d.name),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: p.ink, fontSize: 12 },
      },
      series: [
        {
          type: "bar",
          data: rows.map((d) => d.value),
          barWidth: 12,
          itemStyle: { color, borderRadius: [0, 4, 4, 0] },
          label: {
            show: true,
            position: "right",
            color: p.inkSoft,
            fontSize: 12,
            formatter: (params: unknown) => {
              const it = params as { value: number };
              return `${won(it.value)}  ${Math.round((it.value / total) * 100)}%`;
            },
          },
        },
      ],
    },
  };
}

function trendOption(
  data: { name: string; value: number }[],
  color: string,
  seriesName: string,
  p: LedgerPalette
): EChartsOption {
  return {
    grid: { top: 16, right: 16, bottom: 8, left: 8, containLabel: true },
    tooltip: {
      trigger: "axis",
      backgroundColor: p.surface,
      borderColor: p.rule,
      textStyle: { color: p.ink, fontSize: 12 },
      axisPointer: { type: "line", lineStyle: { color: p.inkSoft, width: 1 } },
      valueFormatter: (v) => (typeof v === "number" ? won(v) : "–"),
    },
    xAxis: {
      type: "category",
      data: data.map((d) => d.name),
      axisLine: { lineStyle: { color: p.rule } },
      axisTick: { show: false },
      axisLabel: { color: p.inkSoft, fontSize: 11 },
    },
    yAxis: {
      type: "value",
      splitNumber: 4,
      axisLabel: { color: p.inkSoft, fontSize: 11, formatter: shortWon },
      splitLine: { lineStyle: { color: p.grid } },
    },
    series: [
      {
        name: seriesName,
        type: "line",
        data: data.map((d) => d.value),
        lineStyle: { width: 2, color },
        itemStyle: { color },
        symbol: "circle",
        symbolSize: 8,
        showSymbol: data.length <= 16,
        areaStyle: { color, opacity: 0.06 },
      },
    ],
  };
}

function shortWon(v: number): string {
  if (Math.abs(v) >= 100000000) return `${(v / 100000000).toLocaleString("ko-KR", { maximumFractionDigits: 1 })}억`;
  if (Math.abs(v) >= 10000) return `${Math.round(v / 10000).toLocaleString("ko-KR")}만`;
  return v.toLocaleString("ko-KR");
}

export function Dashboard() {
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const palette = getLedgerPalette(isDark);
  const [summaryOrder, setSummaryOrder] = useState<string[]>(() => loadOrder(STORAGE_SUMMARY, SUMMARY_IDS));
  const [chartOrder, setChartOrder] = useState<string[]>(() => loadOrder(STORAGE_CHART, CHART_IDS));
  const [hiddenSummaryIds, setHiddenSummaryIds] = useState<string[]>(() => loadHidden(STORAGE_HIDDEN_SUMMARY));
  const [hiddenChartIds, setHiddenChartIds] = useState<string[]>(() => loadHidden(STORAGE_HIDDEN_CHART));
  const defaultRange = useMemo(getDefaultChartDateRange, []);
  const [chartDateFrom, setChartDateFrom] = useState<string>(defaultRange.from);
  const [chartDateTo, setChartDateTo] = useState<string>(defaultRange.to);
  const [chartPeriod, setChartPeriod] = useState<ChartPeriod>(getDefaultChartPeriod);

  const { data: assets = [], isLoading: assetsLoading } = useAssets();
  const { data: assetBalanceRows = [] } = useAssetBalances();
  const assetBalances = useMemo(() => balanceMap(assetBalanceRows), [assetBalanceRows]);
  // 입출금·저축 계좌가 없으면 '쓸 수 있는 돈'·'모은 돈' 카드를 보여 주지 않는다 (계좌를 안 쓰는 사용자의 화면은 그대로)
  const autoHiddenSummaryIds = useMemo(() => {
    const ids: string[] = [];
    if (!assets.some((a) => assetKindOf(a) === "account")) ids.push("spendable");
    if (!assets.some((a) => assetKindOf(a) === "savings")) ids.push("saved");
    return ids;
  }, [assets]);
  const visibleSummaryOrder = useMemo(
    () => summaryOrder.filter((id) => !hiddenSummaryIds.includes(id) && !autoHiddenSummaryIds.includes(id)),
    [summaryOrder, hiddenSummaryIds, autoHiddenSummaryIds]
  );
  const visibleChartOrder = useMemo(
    () => chartOrder.filter((id) => !hiddenChartIds.includes(id)),
    [chartOrder, hiddenChartIds]
  );

  useEffect(() => {
    saveOrder(STORAGE_SUMMARY, summaryOrder);
  }, [summaryOrder]);
  useEffect(() => {
    saveOrder(STORAGE_CHART, chartOrder);
  }, [chartOrder]);
  useEffect(() => {
    saveHidden(STORAGE_HIDDEN_SUMMARY, hiddenSummaryIds);
  }, [hiddenSummaryIds]);
  useEffect(() => {
    saveHidden(STORAGE_HIDDEN_CHART, hiddenChartIds);
  }, [hiddenChartIds]);

  const hideSummary = useCallback((id: string) => {
    setHiddenSummaryIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
  }, []);
  const hideChart = useCallback((id: string) => {
    setHiddenChartIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
  }, []);
  const showSummary = useCallback((id: string) => {
    setHiddenSummaryIds((prev) => prev.filter((x) => x !== id));
  }, []);
  const showChart = useCallback((id: string) => {
    setHiddenChartIds((prev) => prev.filter((x) => x !== id));
  }, []);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      const { active, over } = event;
      if (!over || active.id === over.id) return;
      const activeStr = String(active.id);
      const overStr = String(over.id);
      if (activeStr.startsWith("summary-") && overStr.startsWith("summary-")) {
        const visibleIds = visibleSummaryOrder;
        const oldIndex = visibleIds.indexOf(activeStr.replace("summary-", ""));
        const newIndex = visibleIds.indexOf(overStr.replace("summary-", ""));
        if (oldIndex !== -1 && newIndex !== -1) {
          const reordered = arrayMove(visibleIds, oldIndex, newIndex);
          const hiddenIds = summaryOrder.filter((id) => !visibleIds.includes(id));
          setSummaryOrder([...reordered, ...hiddenIds]);
        }
      } else if (activeStr.startsWith("chart-") && overStr.startsWith("chart-")) {
        const visibleIds = visibleChartOrder;
        const oldIndex = visibleIds.indexOf(activeStr.replace("chart-", ""));
        const newIndex = visibleIds.indexOf(overStr.replace("chart-", ""));
        if (oldIndex !== -1 && newIndex !== -1) {
          const reordered = arrayMove(visibleIds, oldIndex, newIndex);
          const hiddenIds = chartOrder.filter((id) => hiddenChartIds.includes(id));
          setChartOrder([...reordered, ...hiddenIds]);
        }
      }
    },
    [
      visibleSummaryOrder,
      visibleChartOrder,
      summaryOrder,
      chartOrder,
      hiddenChartIds,
    ]
  );

  const expenseFilters = useMemo(
    () => ({
      ...DEFAULT_EXPENSE_FILTERS,
      from: monthStartKey(),
      to: toLocalDateKey(new Date()),
    }),
    []
  );
  const incomeFilters = useMemo(
    () => ({
      ...DEFAULT_INCOME_FILTERS,
      from: monthStartKey(),
      to: toLocalDateKey(new Date()),
    }),
    []
  );
  const expenseFiltersTrend = useMemo(
    () => ({ ...DEFAULT_EXPENSE_FILTERS, from: chartDateFrom, to: chartDateTo }),
    [chartDateFrom, chartDateTo]
  );
  const incomeFiltersTrend = useMemo(
    () => ({ ...DEFAULT_INCOME_FILTERS, from: chartDateFrom, to: chartDateTo }),
    [chartDateFrom, chartDateTo]
  );
  const { data: expenses = [], isLoading: expensesLoading } = useExpenses(expenseFilters);
  const { data: expensesTrend = [] } = useExpenses(expenseFiltersTrend);
  const { data: incomes = [], isLoading: incomesLoading } = useIncomes(incomeFilters);
  const { data: incomesTrend = [] } = useIncomes(incomeFiltersTrend);
  const { data: budgets = [], isLoading: budgetsLoading } = useBudgets();
  const { data: holdings = [], isLoading: holdingsLoading } = useStockHoldings();
  const { data: quotes = {}, isLoading: pricesLoading } = useStockPrices(holdings);
  const { data: savingsGoals = [], isLoading: savingsGoalsLoading } = useSavingsGoals();

  function isExpenseInBudgetPeriod(occurredAt: string, periodStart: string, period: "monthly" | "yearly"): boolean {
    if (period === "monthly") return occurredAt.slice(0, 7) === periodStart.slice(0, 7);
    return occurredAt.slice(0, 4) === periodStart.slice(0, 4);
  }

  const trendExpenseData = useMemo(() => aggregateByPeriod(expensesTrend, chartPeriod), [expensesTrend, chartPeriod]);

  const categoryData = useMemo(() => {
    const byCat: Record<string, number> = {};
    expenses.forEach((e) => {
      const name = e.categories?.name ?? "기타";
      byCat[name] = (byCat[name] ?? 0) + Number(e.amount);
    });
    return Object.entries(byCat).map(([name, value]) => ({ name, value }));
  }, [expenses]);

  const trendIncomeData = useMemo(() => aggregateByPeriod(incomesTrend, chartPeriod), [incomesTrend, chartPeriod]);

  const incomeCategoryData = useMemo(() => {
    const byCat: Record<string, number> = {};
    incomes.forEach((i) => {
      const name = i.categories?.name ?? "기타";
      byCat[name] = (byCat[name] ?? 0) + Number(i.amount);
    });
    return Object.entries(byCat).map(([name, value]) => ({ name, value }));
  }, [incomes]);

  const budgetVsSpentData = useMemo(() => {
    return budgets.map((b) => {
      const spent = expensesTrend
        .filter((e) => e.budget_id === b.id && isExpenseInBudgetPeriod(e.occurred_at, b.period_start, b.period))
        .reduce((sum, e) => sum + Number(e.amount), 0);
      const categoryName = b.categories?.name ?? "기타";
      const label =
        b.period === "yearly"
          ? `${categoryName} (${b.period_start.slice(0, 4)}년)`
          : `${categoryName} (${b.period_start.slice(0, 7)})`;
      return {
        name: label,
        budget: Number(b.amount),
        spent,
      };
    });
  }, [budgets, expensesTrend]);

  const budgetOverrunCount = useMemo(
    () => budgetVsSpentData.filter((d) => d.spent > d.budget).length,
    [budgetVsSpentData]
  );

  // 계좌·카드는 계산된 잔액(asset_balances) 기준. 카드의 갚을 돈은 구성 차트에서 뺀다 (음수 조각은 그릴 수 없음)
  const assetCategoryData = useMemo(() => assetCompositionByCategory(assets, assetBalances), [assets, assetBalances]);

  // 미국 주식은 원화 환산가 기준으로 합산 (달러 가격을 원으로 더하지 않음)
  const totalStockValue = useMemo(() => totalMarketValueKRW(holdings, quotes), [holdings, quotes]);

  const assetChartData = useMemo(() => {
    const base = [...assetCategoryData];
    if (totalStockValue > 0) base.push({ name: "주식", value: totalStockValue });
    return base;
  }, [assetCategoryData, totalStockValue]);

  const totalExpense = useMemo(() => expenses.reduce((sum, e) => sum + Number(e.amount), 0), [expenses]);
  const totalIncome = useMemo(() => incomes.reduce((sum, i) => sum + Number(i.amount), 0), [incomes]);
  const totalBudget = useMemo(() => budgets.reduce((sum, b) => sum + Number(b.amount), 0), [budgets]);
  // 순자산·쓸 수 있는 돈·모은 돈 (자산 화면과 같은 계산). 카드의 갚을 돈은 뺀다
  const money = useMemo(
    () => moneySummary(assets, assetBalances, totalStockValue),
    [assets, assetBalances, totalStockValue]
  );
  // 보유 주식이나 시세를 불러오는 중이면 순자산을 아직 보여 주지 않는다
  const stockPending = holdingsLoading || (pricesLoading && holdings.length > 0);
  const unvaluedCount = useMemo(
    () => (stockPending ? 0 : unvaluedHoldingCount(holdings, quotes)),
    [stockPending, holdings, quotes]
  );
  const netAmount = totalIncome - totalExpense;

  // 이번 달에 해당하는 월 예산만 더한다 (연 예산·지난달 예산 제외)
  const monthBudget = useMemo(() => {
    const now = new Date();
    const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    return budgets
      .filter((b) => b.period === "monthly" && b.period_start.slice(0, 7) === ym)
      .reduce((sum, b) => sum + Number(b.amount), 0);
  }, [budgets]);

  const summaryItems = useMemo(
    () =>
      summaryOrder.map((id) => {
        const label = SUMMARY_LABELS[id] ?? id;
        let value: string;
        let tone: "plus" | "minus" | undefined;
        switch (id) {
          case "expense":
            value = won(totalExpense);
            break;
          case "budget":
            value = won(totalBudget);
            break;
          case "income":
            value = won(totalIncome);
            break;
          case "asset":
            // 시세를 못 불러온 종목이 있으면 빠진 값임을 표시한다
            value = stockPending
              ? "시세 불러오는 중"
              : unvaluedCount > 0
                ? `${won(money.net)} (주식 ${unvaluedCount}종목 제외)`
                : won(money.net);
            break;
          case "spendable":
            value = won(money.spendable);
            tone = money.spendable < 0 ? "minus" : undefined;
            break;
          case "saved":
            value = won(money.saved);
            break;
          case "stock":
            value = pricesLoading && holdings.length > 0 ? "시세 불러오는 중" : won(totalStockValue);
            break;
          default:
            value = signedWon(netAmount);
            tone = netAmount > 0 ? "plus" : netAmount < 0 ? "minus" : undefined;
        }
        return { id, label, value, tone };
      }),
    [summaryOrder, totalExpense, totalBudget, totalIncome, money, totalStockValue, netAmount, pricesLoading, holdings.length, stockPending, unvaluedCount]
  );

  const summarySortableIds = useMemo(
    () => visibleSummaryOrder.map((id) => `summary-${id}`),
    [visibleSummaryOrder]
  );
  const chartSortableIds = useMemo(
    () => visibleChartOrder.map((id) => `chart-${id}`),
    [visibleChartOrder]
  );
  const visibleSummaryItems = useMemo(
    () =>
      visibleSummaryOrder
        .map((id) => summaryItems.find((item) => item.id === id))
        .filter((x): x is (typeof summaryItems)[number] => x != null),
    [visibleSummaryOrder, summaryItems]
  );

  const isLoading =
    expensesLoading || incomesLoading || budgetsLoading || assetsLoading || holdingsLoading || savingsGoalsLoading;

  if (isLoading) {
    return (
      <div className="dashboard">
        <header className="page-header">
          <h1>대시보드</h1>
        </header>
        <div className="month-ledger month-ledger-loading" aria-busy="true" aria-label="이번 달 불러오는 중">
          <CardSkeleton />
        </div>
        <div className="dashboard-summary-grid">
          <CardSkeleton />
          <CardSkeleton />
          <CardSkeleton />
        </div>
      </div>
    );
  }

  const renderChart = (id: string) => {
    const title = id === "line" || id === "lineIncome" ? `${CHART_PERIOD_LABELS[chartPeriod]} ${CHART_TITLES[id]}` : (CHART_TITLES[id] ?? id);
    let body: React.ReactNode;
    if (id === "line" || id === "lineIncome") {
      const data = id === "line" ? trendExpenseData : trendIncomeData;
      const color = id === "line" ? palette.minus : palette.plus;
      body =
        data.length > 0 ? (
          <ReactECharts
            option={trendOption(data, color, id === "line" ? "지출" : "수입", palette)}
            notMerge
            style={{ height: 260, width: "100%" }}
            opts={{ renderer: "svg" }}
          />
        ) : (
          <EmptyChart>선택한 기간에 기록이 없어요</EmptyChart>
        );
    } else if (id === "pie" || id === "pieIncome" || id === "pieAsset") {
      const data = id === "pie" ? categoryData : id === "pieIncome" ? incomeCategoryData : assetChartData;
      const color = id === "pie" ? palette.minus : id === "pieIncome" ? palette.plus : palette.neutral;
      if (data.length > 0) {
        const { option, height } = rankedBarOption(data, color, palette);
        body = <ReactECharts option={option} notMerge style={{ height, width: "100%" }} opts={{ renderer: "svg" }} />;
      } else {
        body = <EmptyChart />;
      }
    } else if (id === "barBudget") {
      body =
        budgetVsSpentData.length > 0 ? (
          <ul className="budget-rows">
            {budgetVsSpentData.map((d) => {
              const pct = d.budget > 0 ? (d.spent / d.budget) * 100 : 0;
              const over = d.spent > d.budget;
              return (
                <li key={d.name} className={over ? "is-over" : undefined}>
                  <div className="budget-row-head">
                    <span className="budget-row-name">{d.name}</span>
                    <span className="budget-row-figures">
                      {won(d.spent)} <span className="budget-row-of">/ {won(d.budget)}</span>
                    </span>
                  </div>
                  <div
                    className="budget-row-track"
                    role="meter"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(Math.min(pct, 100))}
                    aria-label={`${d.name} 예산 사용률 ${Math.round(pct)}%`}
                  >
                    <div className="budget-row-fill" style={{ width: `${Math.min(pct, 100)}%` }} />
                  </div>
                  <div className="budget-row-status">
                    {over ? `${won(d.spent - d.budget)} 초과` : `${Math.round(pct)}% 사용 · ${won(d.budget - d.spent)} 남음`}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyChart>
            예산을 정하면 사용액을 함께 보여 드려요. <a href="#/budgets">예산 정하기</a>
          </EmptyChart>
        );
    } else {
      return null;
    }
    return (
      <SortableChartCard key={id} id={id} title={title} onHide={hideChart}>
        {body}
      </SortableChartCard>
    );
  };

  return (
    <div className="dashboard">
      <header className="page-header">
        <h1>대시보드</h1>
      </header>

      {getBudgetAlertEnabled() && budgetOverrunCount > 0 && (
        <div className="budget-overrun-alert" role="alert">
          <span>예산을 넘은 항목이 {budgetOverrunCount}개 있어요.</span>
          <a href="#/budgets">예산 보기</a>
        </div>
      )}

      <MonthLedger expenses={expenses} totalIncome={totalIncome} monthBudget={monthBudget} isDark={isDark} />

      {savingsGoals.length > 0 && (
        <section className="dashboard-section dashboard-savings-goals" aria-labelledby="dash-goals-title">
          <div className="dashboard-section-head">
            <h2 id="dash-goals-title">저축 목표</h2>
            <a href="#/savings-goals">목표 관리</a>
          </div>
          <ul className="goal-rows">
            {savingsGoals.map((g) => {
              const current = goalProgress(g, assets, assetBalances).current;
              const target = Number(g.target_amount);
              const pct = target > 0 ? Math.min(100, Math.round((current / target) * 100)) : 0;
              return (
                <li key={g.id}>
                  <span className="goal-name">{g.name}</span>
                  <div
                    className="goal-track"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={pct}
                    aria-label={`${g.name} 달성률`}
                  >
                    <div className="goal-fill" style={{ width: `${pct}%` }} />
                  </div>
                  <span className="goal-pct">{pct}%</span>
                  <span className="goal-figures">
                    {won(current)} <span className="goal-of">/ {won(target)}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <section className="dashboard-section" aria-labelledby="dash-summary-title">
          <div className="dashboard-section-head">
            <h2 id="dash-summary-title">요약</h2>
            <span className="dashboard-section-hint">끌어서 순서를 바꿀 수 있어요</span>
          </div>
          <SortableContext items={summarySortableIds} strategy={rectSortingStrategy}>
            <div className="dashboard-summary-grid">
              {visibleSummaryItems.map((item) => (
                <SortableSummaryCard
                  key={item.id}
                  id={item.id}
                  label={item.label}
                  value={item.value}
                  tone={item.tone}
                  onHide={hideSummary}
                />
              ))}
            </div>
          </SortableContext>
        </section>

        <section className="dashboard-section" aria-labelledby="dash-charts-title">
          <div className="dashboard-section-head dashboard-chart-controls">
            <h2 id="dash-charts-title">흐름과 구성</h2>
            <div className="dashboard-chart-filters">
              <div className="dashboard-filter">
                <span>기간</span>
                <DateRangePicker
                  from={chartDateFrom}
                  to={chartDateTo}
                  onChange={(from, to) => {
                    setChartDateFrom(from);
                    setChartDateTo(to);
                  }}
                />
              </div>
              <div className="dashboard-filter">
                <span>집계 단위</span>
                <Select<ChartPeriod>
                  options={
                    [
                      { value: "daily", label: "일별" },
                      { value: "weekly", label: "주별" },
                      { value: "monthly", label: "월별" },
                      { value: "yearly", label: "연별" },
                    ] as SelectOption<ChartPeriod>[]
                  }
                  value={chartPeriod}
                  onChange={(v) => v != null && setChartPeriod(v)}
                  placeholder="집계 단위"
                />
              </div>
            </div>
          </div>
          <SortableContext items={chartSortableIds} strategy={rectSortingStrategy}>
            <div className="dashboard-chart-grid">{visibleChartOrder.map(renderChart)}</div>
          </SortableContext>
        </section>

        {(hiddenSummaryIds.length > 0 || hiddenChartIds.length > 0) && (
          <section className="dashboard-hidden-widgets" aria-labelledby="dash-hidden-title">
            <h3 id="dash-hidden-title">숨긴 항목 {hiddenSummaryIds.length + hiddenChartIds.length}개</h3>
            <div className="dashboard-hidden-list">
              {hiddenSummaryIds.map((id) => (
                <button
                  key={`s-${id}`}
                  type="button"
                  className="dashboard-widget-show-btn"
                  onClick={() => showSummary(id)}
                  aria-label={`${SUMMARY_LABELS[id] ?? id} 다시 표시`}
                >
                  {SUMMARY_LABELS[id] ?? id} 다시 표시
                </button>
              ))}
              {hiddenChartIds.map((id) => (
                <button
                  key={`c-${id}`}
                  type="button"
                  className="dashboard-widget-show-btn"
                  onClick={() => showChart(id)}
                  aria-label={`${CHART_TITLES[id] ?? id} 다시 표시`}
                >
                  {CHART_TITLES[id] ?? id} 다시 표시
                </button>
              ))}
            </div>
          </section>
        )}
      </DndContext>
    </div>
  );
}
