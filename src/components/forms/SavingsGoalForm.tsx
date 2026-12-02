import { useState } from "react";
import { useAssets, useCreateSavingsGoal, useLinkSavingsAccounts, useSavingsGoals, useUpdateSavingsGoal } from "@/api/hooks";
import type { SavingsGoal } from "@/api/savingsGoals";
import { Select, type SelectOption } from "@/components/ui";
import { assetKindOf } from "@/lib/assetBalance";

export interface SavingsGoalFormProps {
  initialData?: SavingsGoal | null;
  onSuccess?: () => void;
}

export function SavingsGoalForm({ initialData, onSuccess }: SavingsGoalFormProps) {
  const isEdit = Boolean(initialData?.id);
  const [name, setName] = useState<string>(initialData?.name ?? "");
  const [targetAmount, setTargetAmount] = useState<string>(
    initialData?.target_amount != null ? String(initialData.target_amount) : ""
  );
  const [currentAmount, setCurrentAmount] = useState<string>(
    initialData?.current_amount != null ? String(initialData.current_amount) : "0"
  );
  const [targetDate, setTargetDate] = useState<string>(initialData?.target_date ?? "");
  const [validationError, setValidationError] = useState<string | null>(null);

  const createGoal = useCreateSavingsGoal();
  const updateGoal = useUpdateSavingsGoal();
  const linkAccounts = useLinkSavingsAccounts();
  const { data: assetsData } = useAssets();
  const assets = assetsData ?? [];
  // 자산을 한 번이라도 불러왔는지는 데이터가 있는지로 판단한다.
  // (isSuccess는 백그라운드 새로고침이 실패하면 false가 되지만, 화면에는 캐시된 목록이 그대로 보인다)
  const assetsLoaded = assetsData !== undefined;
  const { data: goals = [] } = useSavingsGoals();

  // 저축 계좌만 연결할 수 있다. 다른 목표에 연결된 계좌는 고르면 이 목표로 옮긴다.
  const savingsAccounts = assets.filter((a) => assetKindOf(a) === "savings");
  const currentlyLinked = initialData?.id
    ? savingsAccounts.filter((a) => a.savings_goal_id === initialData.id).map((a) => a.id)
    : [];
  // 사용자가 고르기 전까지는 불러온 연결 상태를 그대로 쓴다.
  // (자산을 불러오기 전에 폼이 열리면 처음 값이 빈 배열이라, 그대로 저장하면 연결이 모두 풀린다)
  const [pickedIds, setPickedIds] = useState<string[] | null>(null);
  const linkedIds = pickedIds ?? currentlyLinked;
  const goalName = new Map(goals.map((g) => [g.id, g.name]));
  const accountOptions: SelectOption[] = savingsAccounts.map((a) => {
    const other = a.savings_goal_id && a.savings_goal_id !== initialData?.id ? goalName.get(a.savings_goal_id) : null;
    return { value: a.id, label: other ? `${a.name} (${other} 목표에 연결됨)` : a.name };
  });
  const usesAccounts = linkedIds.length > 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);

    const targetNum = Number(targetAmount);
    const currentNum = Number(currentAmount);
    if (!name.trim()) {
      setValidationError("목표 이름을 입력하세요.");
      return;
    }
    if (!targetAmount.trim() || Number.isNaN(targetNum) || targetNum <= 0) {
      setValidationError("목표 금액을 0보다 큰 숫자로 입력하세요.");
      return;
    }
    if (!usesAccounts && (Number.isNaN(currentNum) || currentNum < 0)) {
      setValidationError("현재 금액을 0 이상으로 입력하세요.");
      return;
    }
    if (!usesAccounts && currentNum > targetNum) {
      setValidationError("현재 금액은 목표 금액을 초과할 수 없습니다.");
      return;
    }

    try {
      if (isEdit && initialData?.id) {
        await updateGoal.mutateAsync({
          id: initialData.id,
          payload: {
            name: name.trim(),
            target_amount: targetNum,
            ...(usesAccounts ? {} : { current_amount: currentNum }),
            target_date: targetDate.trim() || null,
          },
        });
        // 자산을 아직 못 불러왔으면 연결은 건드리지 않는다
        if (assetsLoaded) {
          await linkAccounts.mutateAsync({ goalId: initialData.id, assetIds: linkedIds, currentlyLinked });
        }
      } else {
        const goalId = await createGoal.mutateAsync({
          name: name.trim(),
          target_amount: targetNum,
          current_amount: usesAccounts ? 0 : currentNum,
          target_date: targetDate.trim() || null,
        });
        if (usesAccounts) await linkAccounts.mutateAsync({ goalId, assetIds: linkedIds, currentlyLinked: [] });
      }
      onSuccess?.();
    } catch {
      // Error surfaced via mutation.error
    }
  };

  const errorMessage =
    validationError ??
    (createGoal.error as Error | null)?.message ??
    (updateGoal.error as Error | null)?.message ??
    (linkAccounts.error as Error | null)?.message ??
    null;
  const isPending = createGoal.isPending || updateGoal.isPending || linkAccounts.isPending;
  const errorId = "savings-goal-form-error";

  return (
    <form onSubmit={handleSubmit} aria-describedby={errorMessage ? errorId : undefined}>
      {errorMessage && (
        <div id={errorId} className="error-alert" role="alert" aria-live="assertive" style={{ marginBottom: "1rem" }}>
          {errorMessage}
        </div>
      )}
      <div className="form-field">
        <label htmlFor="savings-goal-name" className="form-label">
          목표 이름 *
        </label>
        <input
          id="savings-goal-name"
          type="text"
          className="input-text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="예: 비상금 500만원"
          aria-required="true"
          aria-invalid={!!errorMessage}
        />
      </div>
      <div className="form-field">
        <label htmlFor="savings-goal-target" className="form-label">
          목표 금액 *
        </label>
        <input
          id="savings-goal-target"
          type="number"
          min={1}
          className="input-number"
          value={targetAmount}
          onChange={(e) => setTargetAmount(e.target.value)}
          placeholder="목표 금액"
          aria-required="true"
          aria-invalid={!!errorMessage}
        />
      </div>
      {savingsAccounts.length > 0 && (
        <div className="form-field">
          <span className="form-label">연결할 저축 계좌</span>
          <Select<string>
            multiple
            options={accountOptions}
            value={linkedIds}
            onChange={(ids) => setPickedIds(ids)}
            placeholder="저축 계좌 선택 (선택)"
          />
          <p className="form-hint">
            연결하면 계좌 잔액으로 모은 금액을 계산해요. 계좌에서 돈을 꺼내면 진행률도 그만큼 줄어요.
          </p>
        </div>
      )}
      {!usesAccounts && (
        <div className="form-field">
          <label htmlFor="savings-goal-current" className="form-label">
            현재 금액
          </label>
          <input
            id="savings-goal-current"
            type="number"
            min={0}
            className="input-number"
            value={currentAmount}
            onChange={(e) => setCurrentAmount(e.target.value)}
            placeholder="0"
            aria-invalid={!!errorMessage}
          />
        </div>
      )}
      <div className="form-field">
        <label htmlFor="savings-goal-date" className="form-label">
          목표일 (선택)
        </label>
        <input
          id="savings-goal-date"
          type="date"
          className="input-text"
          value={targetDate}
          onChange={(e) => setTargetDate(e.target.value)}
        />
      </div>
      <div className="form-actions">
        <button type="submit" className="btn-primary" disabled={isPending}>
          {isPending ? "저장 중..." : isEdit ? "수정" : "저장"}
        </button>
      </div>
    </form>
  );
}
