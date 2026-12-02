import { downloadCsv, toCsv } from "@/lib/csv";
import { todayInSeoul } from "@/lib/recurrence";

type TransactionRow = {
  occurred_at: string;
  amount: number;
  memo: string | null;
  categories?: { name: string } | null;
};

function downloadTransactionsCsv(rows: TransactionRow[], filenamePrefix: string): void {
  const csv = toCsv(
    ["날짜", "카테고리", "금액", "메모"],
    rows.map((row) => [row.occurred_at, row.categories?.name ?? "", row.amount, row.memo ?? ""])
  );
  downloadCsv(csv, `${filenamePrefix}_${todayInSeoul()}.csv`);
}

/** 지출 목록 화면에 보이는 행(필터 적용)을 CSV로 내려받는다. */
export function downloadExpensesCsv(rows: TransactionRow[], filenamePrefix = "expenses"): void {
  downloadTransactionsCsv(rows, filenamePrefix);
}

/** 수입 목록 화면에 보이는 행(필터 적용)을 CSV로 내려받는다. */
export function downloadIncomesCsv(rows: TransactionRow[], filenamePrefix = "incomes"): void {
  downloadTransactionsCsv(rows, filenamePrefix);
}
