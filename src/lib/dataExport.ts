import { supabase } from "@/lib/supabase";
import { toCsv, type CsvCell } from "@/lib/csv";

/** Supabase(PostgREST)는 요청 한 번에 최대 1000행만 돌려주므로 나눠서 모두 가져온다. */
export const PAGE_SIZE = 1000;

type PageResult<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

export async function fetchAllPages<T>(fetchPage: (from: number, to: number) => PageResult<T>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await fetchPage(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    const page = data ?? [];
    rows.push(...page);
    if (page.length < PAGE_SIZE) return rows;
  }
}

const RECURRENCE_LABEL: Record<string, string> = { weekly: "매주", monthly: "매월" };
const BUDGET_PERIOD_LABEL: Record<string, string> = { monthly: "월", yearly: "연" };
const MARKET_LABEL: Record<string, string> = { KR: "국내", US: "해외" };
const SIDE_LABEL: Record<string, string> = { buy: "매수", sell: "매도" };
const EXCHANGE_LABEL: Record<string, string> = { NAS: "NASDAQ", NYS: "NYSE", AMS: "AMEX" };
const TRANSFER_SOURCE_LABEL: Record<string, string> = { manual: "직접 기록", card_auto: "카드 자동 결제" };

function recurrenceCells(freq: string | null, interval: number | null, next: string | null): CsvCell[] {
  const label = freq ? RECURRENCE_LABEL[freq] : undefined;
  if (!label) return ["", "", ""];
  return [label, interval ?? 1, next ?? ""];
}

function budgetLabel(budget: { period: string; period_start: string } | null | undefined): string {
  if (!budget) return "";
  return budget.period === "yearly"
    ? `${budget.period_start.slice(0, 4)}년 예산`
    : `${budget.period_start.slice(0, 7)} 예산`;
}

type Named = { name: string } | null;

export interface ExportDataset {
  key: string;
  label: string;
  filename: string;
  /** 사용자 데이터를 모두 가져와 CSV 문자열과 행 수를 돌려준다. RLS로 본인 데이터만 조회된다. */
  build: () => Promise<{ csv: string; count: number }>;
}

function dataset<T>(
  key: string,
  label: string,
  headers: string[],
  fetchPage: (from: number, to: number) => PageResult<T>,
  toRow: (row: T) => CsvCell[]
): ExportDataset {
  return {
    key,
    label,
    filename: `${label}.csv`,
    build: async () => {
      const rows = await fetchAllPages(fetchPage);
      return { csv: toCsv(headers, rows.map(toRow)), count: rows.length };
    },
  };
}

type ExpenseExportRow = {
  occurred_at: string;
  amount: number;
  memo: string | null;
  recurrence_frequency: string | null;
  recurrence_interval: number | null;
  next_occurrence: string | null;
  categories: Named;
  budgets: { period: string; period_start: string } | null;
  /** 결제 수단(지출) / 입금 계좌(수입) */
  assets: Named;
};
type IncomeExportRow = Omit<ExpenseExportRow, "budgets">;
type TransferExportRow = {
  occurred_at: string;
  amount: number;
  memo: string | null;
  source: string;
  from_asset: Named;
  to_asset: Named;
};

export const EXPORT_DATASETS: ExportDataset[] = [
  dataset<ExpenseExportRow>(
    "expenses",
    "지출",
    ["날짜", "카테고리", "금액", "메모", "예산", "반복", "반복 간격", "다음 발생일", "결제 수단"],
    (from, to) =>
      supabase
        .from("expenses")
        .select(
          "occurred_at, amount, memo, recurrence_frequency, recurrence_interval, next_occurrence, categories(name), budgets(period, period_start), assets(name)"
        )
        .order("occurred_at", { ascending: false })
        .order("id")
        .range(from, to) as unknown as PageResult<ExpenseExportRow>,
    (r) => [
      r.occurred_at,
      r.categories?.name ?? "",
      r.amount,
      r.memo ?? "",
      budgetLabel(r.budgets),
      ...recurrenceCells(r.recurrence_frequency, r.recurrence_interval, r.next_occurrence),
      r.assets?.name ?? "",
    ]
  ),
  dataset<IncomeExportRow>(
    "incomes",
    "수입",
    ["날짜", "카테고리", "금액", "메모", "반복", "반복 간격", "다음 발생일", "입금 계좌"],
    (from, to) =>
      supabase
        .from("incomes")
        .select(
          "occurred_at, amount, memo, recurrence_frequency, recurrence_interval, next_occurrence, categories(name), assets(name)"
        )
        .order("occurred_at", { ascending: false })
        .order("id")
        .range(from, to) as unknown as PageResult<IncomeExportRow>,
    (r) => [
      r.occurred_at,
      r.categories?.name ?? "",
      r.amount,
      r.memo ?? "",
      ...recurrenceCells(r.recurrence_frequency, r.recurrence_interval, r.next_occurrence),
      r.assets?.name ?? "",
    ]
  ),
  dataset<TransferExportRow>(
    "transfers",
    "이체",
    ["날짜", "보낸 곳", "받은 곳", "금액", "메모", "구분"],
    (from, to) =>
      supabase
        .from("transfers")
        .select(
          "occurred_at, amount, memo, source, from_asset:assets!transfers_from_asset_id_fkey(name), to_asset:assets!transfers_to_asset_id_fkey(name)"
        )
        .order("occurred_at", { ascending: false })
        .order("id")
        .range(from, to) as unknown as PageResult<TransferExportRow>,
    (r) => [
      r.occurred_at,
      r.from_asset?.name ?? "",
      r.to_asset?.name ?? "",
      r.amount,
      r.memo ?? "",
      TRANSFER_SOURCE_LABEL[r.source] ?? r.source,
    ]
  ),
  dataset<{ name: string; amount: number; updated_at: string; categories: Named }>(
    "assets",
    "자산",
    ["이름", "카테고리", "금액", "수정일"],
    (from, to) =>
      supabase
        .from("assets")
        .select("name, amount, updated_at, categories(name)")
        .order("updated_at", { ascending: false })
        .order("id")
        .range(from, to) as unknown as PageResult<{ name: string; amount: number; updated_at: string; categories: Named }>,
    (r) => [r.name, r.categories?.name ?? "", r.amount, r.updated_at.slice(0, 10)]
  ),
  dataset<{ period: string; period_start: string; amount: number; categories: Named }>(
    "budgets",
    "예산",
    ["카테고리", "주기", "기간 시작일", "금액"],
    (from, to) =>
      supabase
        .from("budgets")
        .select("period, period_start, amount, categories(name)")
        .order("period_start", { ascending: false })
        .order("id")
        .range(from, to) as unknown as PageResult<{ period: string; period_start: string; amount: number; categories: Named }>,
    (r) => [r.categories?.name ?? "", BUDGET_PERIOD_LABEL[r.period] ?? r.period, r.period_start, r.amount]
  ),
  dataset<{
    market: string;
    exchange: string | null;
    symbol: string;
    name: string | null;
    quantity: number;
    average_buy_price: number;
    memo: string | null;
    updated_at: string;
  }>(
    "stock_holdings",
    "보유 주식",
    ["시장", "거래소", "종목코드", "종목명", "수량", "평균 매입가", "메모", "수정일"],
    (from, to) =>
      supabase
        .from("stock_holdings")
        .select("market, exchange, symbol, name, quantity, average_buy_price, memo, updated_at")
        .order("updated_at", { ascending: false })
        .order("id")
        .range(from, to) as unknown as PageResult<{
        market: string;
        exchange: string | null;
        symbol: string;
        name: string | null;
        quantity: number;
        average_buy_price: number;
        memo: string | null;
        updated_at: string;
      }>,
    (r) => [
      MARKET_LABEL[r.market] ?? r.market,
      r.exchange ? (EXCHANGE_LABEL[r.exchange] ?? r.exchange) : "",
      r.symbol,
      r.name ?? "",
      r.quantity,
      r.average_buy_price,
      r.memo ?? "",
      r.updated_at.slice(0, 10),
    ]
  ),
  dataset<{
    occurred_at: string;
    market: string;
    symbol: string;
    side: string;
    quantity: number;
    price: number;
    memo: string | null;
  }>(
    "stock_transactions",
    "주식 거래",
    ["날짜", "시장", "종목코드", "구분", "수량", "가격", "메모"],
    (from, to) =>
      supabase
        .from("stock_transactions")
        .select("occurred_at, market, symbol, side, quantity, price, memo")
        .order("occurred_at", { ascending: false })
        .order("id")
        .range(from, to) as unknown as PageResult<{
        occurred_at: string;
        market: string;
        symbol: string;
        side: string;
        quantity: number;
        price: number;
        memo: string | null;
      }>,
    (r) => [
      r.occurred_at,
      MARKET_LABEL[r.market] ?? r.market,
      r.symbol,
      SIDE_LABEL[r.side] ?? r.side,
      r.quantity,
      r.price,
      r.memo ?? "",
    ]
  ),
  dataset<{ market: string; symbol: string; target_pct: number }>(
    "portfolio_targets",
    "목표 비중",
    ["시장", "종목코드", "목표 비중(%)"],
    (from, to) =>
      supabase
        .from("portfolio_targets")
        .select("market, symbol, target_pct")
        .order("market")
        .order("symbol")
        .order("id")
        .range(from, to) as unknown as PageResult<{ market: string; symbol: string; target_pct: number }>,
    (r) => [MARKET_LABEL[r.market] ?? r.market, r.symbol, r.target_pct]
  ),
  dataset<{ name: string; target_amount: number; current_amount: number; target_date: string | null }>(
    "savings_goals",
    "저축 목표",
    ["이름", "목표 금액", "현재 금액", "목표일"],
    (from, to) =>
      supabase
        .from("savings_goals")
        .select("name, target_amount, current_amount, target_date")
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to) as unknown as PageResult<{
        name: string;
        target_amount: number;
        current_amount: number;
        target_date: string | null;
      }>,
    (r) => [r.name, r.target_amount, r.current_amount, r.target_date ?? ""]
  ),
];
