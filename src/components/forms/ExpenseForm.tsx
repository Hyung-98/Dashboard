import { useState } from "react";
import { resolveNextOccurrence, todayInSeoul } from "@/lib/recurrence";
import { useAssets, useCategories, useCreateExpense, useUpdateExpense, useBudgets } from "@/api/hooks";
import { assetKindOf, isTrackedAsset } from "@/lib/assetBalance";
import { Select, type SelectOption } from "@/components/ui";
import type { ExpenseWithCategory } from "@/types/domain";

export interface ExpenseFormProps {
  initialData?: ExpenseWithCategory | null;
  onSuccess?: () => void;
}

export function ExpenseForm({ initialData, onSuccess }: ExpenseFormProps) {
  const isEdit = Boolean(initialData?.id);
  const [categoryId, setCategoryId] = useState<string | null>(initialData?.category_id ?? null);
  const [amount, setAmount] = useState<string>(initialData?.amount != null ? String(initialData.amount) : "");
  const [occurredAt, setOccurredAt] = useState<string>(initialData?.occurred_at ?? "");
  const [memo, setMemo] = useState<string>(initialData?.memo ?? "");
  const [budgetId, setBudgetId] = useState<string | null>(initialData?.budget_id ?? null);
  const [assetId, setAssetId] = useState<string | null>(initialData?.asset_id ?? null);
  const [recurrenceFrequency, setRecurrenceFrequency] = useState<"none" | "weekly" | "monthly">(
    (initialData?.recurrence_frequency as "none" | "weekly" | "monthly") ?? "none"
  );
  const [recurrenceInterval, setRecurrenceInterval] = useState<number>(
    initialData?.recurrence_interval ?? 1
  );
  const [validationError, setValidationError] = useState<string | null>(null);

  const { data: categories = [] } = useCategories();
  const { data: budgets = [] } = useBudgets();
  const { data: assets = [] } = useAssets();
  const createExpense = useCreateExpense();
  const updateExpense = useUpdateExpense();

  const expenseCategories = categories.filter((c) => c.type === "expense");
  const categoryOptions: SelectOption[] = expenseCategories.map((c) => ({
    value: c.id,
    label: c.name,
  }));
  const budgetOptions: SelectOption[] = budgets.map((b) => ({
    value: b.id,
    label: `${b.categories?.name ?? "-"} / ${b.amount.toLocaleString()}원`,
  }));

  // 결제 수단: 계좌·카드. 하나도 없으면 칸을 숨긴다 (이미 연결된 기록을 고칠 때는 보여 준다)
  // 저축 계좌는 지출 결제 수단이 될 수 없다 (DB 트리거로도 막는다)
  const paymentAssets = assets.filter((a) => isTrackedAsset(a) && assetKindOf(a) !== "savings");
  const paymentOptions: SelectOption[] = [
    { value: "", label: "선택 안 함" },
    ...paymentAssets.map((a) => ({
      value: a.id,
      label: assetKindOf(a) === "card" ? `${a.name} (카드)` : a.name,
    })),
  ];
  const showPayment = paymentAssets.length > 0 || Boolean(initialData?.asset_id);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);

    const amountNum = Number(amount);
    if (!categoryId) {
      setValidationError("카테고리를 선택하세요.");
      return;
    }
    if (!amount.trim() || Number.isNaN(amountNum) || amountNum <= 0) {
      setValidationError("금액을 0보다 큰 숫자로 입력하세요.");
      return;
    }
    if (!occurredAt.trim()) {
      setValidationError("발생일을 입력하세요.");
      return;
    }

    const freq = recurrenceFrequency === "none" ? null : recurrenceFrequency;
    const nextOcc = resolveNextOccurrence(
      { occurred_at: occurredAt, recurrence_frequency: freq, recurrence_interval: recurrenceInterval },
      isEdit && initialData
        ? {
            occurred_at: initialData.occurred_at,
            recurrence_frequency: (initialData.recurrence_frequency as "weekly" | "monthly" | null) ?? null,
            recurrence_interval: initialData.recurrence_interval ?? 1,
            next_occurrence: initialData.next_occurrence ?? null,
          }
        : null,
      todayInSeoul()
    );

    try {
      if (isEdit && initialData?.id) {
        await updateExpense.mutateAsync({
          id: initialData.id,
          payload: {
            category_id: categoryId,
            amount: amountNum,
            occurred_at: occurredAt,
            memo: memo.trim() || null,
            budget_id: budgetId || null,
            asset_id: assetId || null,
            recurrence_frequency: freq,
            recurrence_interval: recurrenceInterval,
            next_occurrence: nextOcc,
          },
        });
      } else {
        await createExpense.mutateAsync({
          category_id: categoryId,
          amount: amountNum,
          occurred_at: occurredAt,
          memo: memo.trim() || null,
          budget_id: budgetId || null,
          asset_id: assetId || null,
          recurrence_frequency: freq,
          recurrence_interval: recurrenceInterval,
          next_occurrence: nextOcc,
        });
      }
      onSuccess?.();
    } catch {
      // Error is available on createExpense.error / updateExpense.error
    }
  };

  const errorMessage =
    validationError ??
    (createExpense.error as Error | null)?.message ??
    (updateExpense.error as Error | null)?.message ??
    null;
  const isPending = createExpense.isPending || updateExpense.isPending;
  const errorId = "expense-form-error";

  return (
    <form onSubmit={handleSubmit} aria-describedby={errorMessage ? errorId : undefined}>
      {errorMessage && (
        <div id={errorId} className="error-alert" role="alert" aria-live="assertive" style={{ marginBottom: "1rem" }}>
          {errorMessage}
        </div>
      )}
      <div className="form-field">
        <label htmlFor="expense-category" className="form-label">
          카테고리 *
        </label>
        <Select
          options={categoryOptions}
          value={categoryId}
          onChange={setCategoryId}
          placeholder="카테고리 선택"
        />
      </div>
      <div className="form-field">
        <label htmlFor="expense-amount" className="form-label">
          금액 *
        </label>
        <input
          id="expense-amount"
          type="number"
          min={1}
          className="input-number"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="금액"
          aria-required="true"
          aria-invalid={!!errorMessage}
        />
      </div>
      <div className="form-field">
        <label htmlFor="expense-occurred-at" className="form-label">
          발생일 *
        </label>
        <input
          id="expense-occurred-at"
          type="date"
          className="input-text"
          value={occurredAt}
          onChange={(e) => setOccurredAt(e.target.value)}
          aria-required="true"
          aria-invalid={!!errorMessage}
        />
      </div>
      <div className="form-field">
        <label htmlFor="expense-memo" className="form-label">
          메모
        </label>
        <input
          id="expense-memo"
          type="text"
          className="input-text"
          value={memo}
          onChange={(e) => setMemo(e.target.value)}
          placeholder="메모 (선택)"
        />
      </div>
      {showPayment && (
        <div className="form-field">
          <span className="form-label">결제 수단</span>
          <Select
            options={paymentOptions}
            value={assetId ?? ""}
            onChange={(v) => setAssetId(v || null)}
            placeholder="결제 수단 선택 (선택)"
          />
          <p className="form-hint">카드를 고르면 통장 잔액은 결제일에 줄어들어요.</p>
        </div>
      )}
      <div className="form-field">
        <label htmlFor="expense-budget" className="form-label">
          예산 연결
        </label>
        <Select options={budgetOptions} value={budgetId} onChange={setBudgetId} placeholder="예산 선택 (선택)" />
      </div>
      <div className="form-field">
        <label className="form-label">반복</label>
        <Select<"none" | "weekly" | "monthly">
          options={[
            { value: "none", label: "반복 없음" },
            { value: "weekly", label: "매주" },
            { value: "monthly", label: "매월" },
          ]}
          value={recurrenceFrequency}
          onChange={(v) => v != null && setRecurrenceFrequency(v)}
          placeholder="반복"
        />
        {recurrenceFrequency !== "none" && (
          <div style={{ marginTop: 6 }}>
            <label htmlFor="expense-recurrence-interval" className="form-label" style={{ fontSize: "0.875rem" }}>
              간격
            </label>
            <input
              id="expense-recurrence-interval"
              type="number"
              min={1}
              className="input-number"
              value={recurrenceInterval}
              onChange={(e) => setRecurrenceInterval(Math.max(1, Number(e.target.value) || 1))}
              style={{ width: 80 }}
              aria-label="반복 간격"
            />
            <span style={{ marginLeft: 6, color: "var(--color-text-secondary)" }}>
              {recurrenceFrequency === "weekly" ? "주마다" : "개월마다"}
            </span>
            <p className="form-hint" style={{ marginTop: 4, fontSize: "0.8125rem", color: "var(--color-text-secondary)" }}>
              다음 발생일이 되면 같은 지출이 자동으로 추가됩니다. 말일(31일 등)은 그 달의 마지막 날로 맞춥니다. 수정할 때 날짜·주기를 바꾸면 오늘 이후부터 새 일정으로 추가됩니다.
            </p>
          </div>
        )}
      </div>
      <div className="form-actions">
        <button type="submit" className="btn-primary" disabled={isPending}>
          {isPending ? "저장 중..." : isEdit ? "수정" : "저장"}
        </button>
      </div>
    </form>
  );
}
