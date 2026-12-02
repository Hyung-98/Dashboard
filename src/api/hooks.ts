import { useQuery, useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { fetchCategories, seedDefaultCategories, createCategory, updateCategory, deleteCategory } from "./categories";
import { fetchExpenses, createExpense, updateExpense, deleteExpense } from "./expenses";
import { fetchBudgets, createBudget, updateBudget, deleteBudget } from "./budgets";
import {
  fetchAssets,
  createAsset,
  updateAsset,
  deleteAsset,
  reconcileAsset,
  fetchAssetBalances,
  fetchRecentTransfers,
  createTransfer,
  deleteTransfer,
} from "./assets";
import { fetchIncomes, createIncome, updateIncome, deleteIncome } from "./incomes";
import { fetchStockHoldings, createStockHolding, updateStockHolding, deleteStockHolding } from "./stocks";
import { fetchStockTransactions, createStockTransaction, deleteStockTransaction } from "./stockTransactions";
import {
  fetchSavingsGoals,
  createSavingsGoal,
  updateSavingsGoal,
  deleteSavingsGoal,
  linkSavingsAccounts,
} from "./savingsGoals";
import { fetchPortfolioTargets, upsertPortfolioTargets } from "./portfolioTargets";
import { getCurrentPrices, priceKey } from "./stockPrice";
import { fetchBrokerStatus, syncBroker } from "./broker";
import type { BrokerId } from "@/types/database";
import type { StockHolding } from "@/types/domain";
import { queryKeys } from "./queryKeys";
import type { ExpenseFilters } from "@/types/filters";
import type { IncomeFilters } from "@/types/filters";
import type { Insertable, Updatable } from "@/types/database";

/** 계산된 잔액은 지출·수입·이체·자산 기록에서 나온다. 그중 하나가 바뀌면 함께 다시 불러온다. */
function invalidateBalances(queryClient: QueryClient) {
  queryClient.invalidateQueries({ queryKey: queryKeys.assetBalances() });
}

export function useCategories() {
  return useQuery({
    queryKey: queryKeys.categories(),
    queryFn: fetchCategories,
  });
}

export function useSeedDefaultCategories() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: seedDefaultCategories,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.categories() });
    },
  });
}

export function useCreateCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: Omit<Insertable<"categories">, "id" | "user_id">) => createCategory(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.categories() });
    },
  });
}

export function useUpdateCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: Updatable<"categories"> }) => updateCategory(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.categories() });
    },
  });
}

export function useDeleteCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteCategory,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.categories() });
    },
  });
}

export function useExpenses(filters: ExpenseFilters) {
  return useQuery({
    queryKey: queryKeys.expenses(filters),
    queryFn: () => fetchExpenses(filters),
  });
}

export function useBudgets() {
  return useQuery({
    queryKey: queryKeys.budgets(),
    queryFn: fetchBudgets,
  });
}

export function useAssets() {
  return useQuery({
    queryKey: queryKeys.assets(),
    queryFn: fetchAssets,
  });
}

export function useCreateExpense() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: Omit<Insertable<"expenses">, "id" | "created_at" | "user_id">) => createExpense(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [...queryKeys.all, "expenses"] });
      invalidateBalances(queryClient);
    },
  });
}

export function useUpdateExpense() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: Updatable<"expenses"> }) => updateExpense(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [...queryKeys.all, "expenses"] });
      invalidateBalances(queryClient);
    },
  });
}

export function useDeleteExpense() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteExpense,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [...queryKeys.all, "expenses"] });
      invalidateBalances(queryClient);
    },
  });
}

export function useCreateBudget() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: Omit<Insertable<"budgets">, "id" | "user_id">) => createBudget(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.budgets() });
    },
  });
}

export function useUpdateBudget() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: Updatable<"budgets"> }) => updateBudget(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.budgets() });
    },
  });
}

export function useDeleteBudget() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteBudget,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.budgets() });
    },
  });
}

export function useCreateAsset() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: Omit<Insertable<"assets">, "id" | "updated_at" | "user_id">) => createAsset(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.assets() });
      queryClient.invalidateQueries({ queryKey: queryKeys.transfers() });
      invalidateBalances(queryClient);
    },
  });
}

export function useUpdateAsset() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: Updatable<"assets"> }) => updateAsset(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.assets() });
      queryClient.invalidateQueries({ queryKey: queryKeys.transfers() });
      invalidateBalances(queryClient);
    },
  });
}

export function useDeleteAsset() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteAsset,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.assets() });
      queryClient.invalidateQueries({ queryKey: queryKeys.transfers() });
      invalidateBalances(queryClient);
    },
  });
}

export function useReconcileAsset() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, amount }: { id: string; amount: number }) => reconcileAsset(id, amount),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.assets() });
      invalidateBalances(queryClient);
    },
  });
}

export function useAssetBalances() {
  return useQuery({
    queryKey: queryKeys.assetBalances(),
    queryFn: fetchAssetBalances,
  });
}

export function useTransfers() {
  return useQuery({
    queryKey: queryKeys.transfers(),
    queryFn: fetchRecentTransfers,
  });
}

export function useCreateTransfer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createTransfer,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.transfers() });
      invalidateBalances(queryClient);
    },
  });
}

export function useDeleteTransfer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteTransfer,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.transfers() });
      invalidateBalances(queryClient);
    },
  });
}

/** 증권 계좌 연동 상태 (소유자에게만 enabled) */
export function useBrokerStatus() {
  return useQuery({
    queryKey: queryKeys.brokerStatus(),
    queryFn: fetchBrokerStatus,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
}

/** 증권사에서 보유 종목·예수금을 가져온다. 성공하면 주식·자산·잔액을 다시 불러온다. */
export function useBrokerSync() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (broker: BrokerId) => syncBroker(broker),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.stocks() });
      queryClient.invalidateQueries({ queryKey: queryKeys.assets() });
      invalidateBalances(queryClient);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.brokerStatus() });
    },
  });
}

export function useStockHoldings() {
  return useQuery({
    queryKey: queryKeys.stocks(),
    queryFn: fetchStockHoldings,
  });
}

const STOCK_PRICE_STALE_MS = 10 * 60 * 1000;

export function useStockPrices(holdings: StockHolding[]) {
  const keys = holdings
    .map((h) => priceKey(h.market, h.symbol))
    .sort()
    .join(",");
  return useQuery({
    queryKey: [...queryKeys.stocks(), "prices", keys],
    queryFn: () =>
      getCurrentPrices(
        holdings.map((h) => ({
          symbol: h.symbol,
          market: h.market,
          exchange: (h as { exchange?: string | null }).exchange ?? undefined,
        }))
      ),
    enabled: holdings.length > 0,
    staleTime: STOCK_PRICE_STALE_MS,
  });
}

export function useCreateStockHolding() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: Omit<Insertable<"stock_holdings">, "id" | "updated_at" | "user_id">) =>
      createStockHolding(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.stocks() });
    },
  });
}

export function useUpdateStockHolding() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: Updatable<"stock_holdings"> }) =>
      updateStockHolding(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.stocks() });
    },
  });
}

export function useDeleteStockHolding() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteStockHolding,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.stocks() });
    },
  });
}

export function useStockTransactions() {
  return useQuery({
    queryKey: queryKeys.stockTransactions(),
    queryFn: fetchStockTransactions,
  });
}

export function useCreateStockTransaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: Omit<Insertable<"stock_transactions">, "id" | "created_at" | "user_id">) =>
      createStockTransaction(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.stockTransactions() });
    },
  });
}

export function useDeleteStockTransaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteStockTransaction,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.stockTransactions() });
    },
  });
}

export function useIncomes(filters: IncomeFilters) {
  return useQuery({
    queryKey: queryKeys.incomes(filters),
    queryFn: () => fetchIncomes(filters),
  });
}

export function useCreateIncome() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: Omit<Insertable<"incomes">, "id" | "created_at" | "user_id">) => createIncome(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [...queryKeys.all, "incomes"] });
      invalidateBalances(queryClient);
    },
  });
}

export function useUpdateIncome() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: Updatable<"incomes"> }) => updateIncome(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [...queryKeys.all, "incomes"] });
      invalidateBalances(queryClient);
    },
  });
}

export function useDeleteIncome() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteIncome,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [...queryKeys.all, "incomes"] });
      invalidateBalances(queryClient);
    },
  });
}

export function useSavingsGoals() {
  return useQuery({
    queryKey: queryKeys.savingsGoals(),
    queryFn: fetchSavingsGoals,
  });
}

export function useCreateSavingsGoal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: Omit<Insertable<"savings_goals">, "id" | "created_at" | "updated_at" | "user_id">) =>
      createSavingsGoal(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.savingsGoals() });
    },
  });
}

export function useUpdateSavingsGoal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: Updatable<"savings_goals"> }) => updateSavingsGoal(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.savingsGoals() });
    },
  });
}

/** 목표에 저축 계좌를 연결·해제한다 (assets.savings_goal_id) */
export function useLinkSavingsAccounts() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ goalId, assetIds, currentlyLinked }: { goalId: string; assetIds: string[]; currentlyLinked: string[] }) =>
      linkSavingsAccounts(goalId, assetIds, currentlyLinked),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.assets() });
      queryClient.invalidateQueries({ queryKey: queryKeys.savingsGoals() });
    },
  });
}

export function useDeleteSavingsGoal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteSavingsGoal,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.savingsGoals() });
      // 연결됐던 저축 계좌의 savings_goal_id가 NULL이 된다
      queryClient.invalidateQueries({ queryKey: queryKeys.assets() });
    },
  });
}

export function usePortfolioTargets() {
  return useQuery({
    queryKey: queryKeys.portfolioTargets(),
    queryFn: fetchPortfolioTargets,
  });
}

export function useUpsertPortfolioTargets() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: upsertPortfolioTargets,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.portfolioTargets() });
    },
  });
}
