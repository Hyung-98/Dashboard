import type { ExpenseFilters } from "@/types/filters";
import type { IncomeFilters } from "@/types/filters";

export const queryKeys = {
  all: ["dashboard"] as const,
  categories: () => [...queryKeys.all, "categories"] as const,
  expenses: (filters: ExpenseFilters) => [...queryKeys.all, "expenses", filters] as const,
  budgets: () => [...queryKeys.all, "budgets"] as const,
  assets: () => [...queryKeys.all, "assets"] as const,
  /** 계산된 잔액. 지출·수입·이체·자산이 바뀌면 함께 무효화한다 */
  assetBalances: () => [...queryKeys.all, "assetBalances"] as const,
  transfers: () => [...queryKeys.all, "transfers"] as const,
  brokerStatus: () => [...queryKeys.all, "brokerStatus"] as const,
  incomes: (filters: IncomeFilters) => [...queryKeys.all, "incomes", filters] as const,
  stocks: () => [...queryKeys.all, "stocks"] as const,
  stockTransactions: () => [...queryKeys.all, "stockTransactions"] as const,
  savingsGoals: () => [...queryKeys.all, "savingsGoals"] as const,
  portfolioTargets: () => [...queryKeys.all, "portfolioTargets"] as const,
};
