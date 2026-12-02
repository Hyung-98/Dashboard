import { useState } from "react";
import { useReconcileAsset } from "@/api/hooks";
import { won } from "@/lib/format";
import type { Asset } from "@/types/domain";

export interface ReconcileFormProps {
  asset: Pick<Asset, "id" | "name" | "kind">;
  /** 지금 계산된 잔액 (카드는 갚을 돈) */
  currentBalance: number;
  onSuccess?: () => void;
}

/** 실제 잔액 맞추기: 은행·카드 앱에 보이는 금액을 넣으면 그 금액과 오늘이 새 기준이 된다. */
export function ReconcileForm({ asset, currentBalance, onSuccess }: ReconcileFormProps) {
  const isCard = asset.kind === "card";
  const [amount, setAmount] = useState(String(currentBalance));
  const [validationError, setValidationError] = useState<string | null>(null);
  const reconcile = useReconcileAsset();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);
    const amountNum = Number(amount);
    if (!amount.trim() || Number.isNaN(amountNum) || amountNum < 0) {
      setValidationError("0 이상의 숫자로 입력하세요.");
      return;
    }
    try {
      await reconcile.mutateAsync({ id: asset.id, amount: amountNum });
      onSuccess?.();
    } catch {
      // reconcile.error로 표시
    }
  };

  const errorMessage = validationError ?? (reconcile.error as Error | null)?.message ?? null;
  const label = isCard ? "실제 갚을 돈" : "실제 잔액";

  return (
    <form onSubmit={handleSubmit}>
      {errorMessage && (
        <div className="error-alert" role="alert" aria-live="assertive" style={{ marginBottom: "1rem" }}>
          {errorMessage}
        </div>
      )}
      <div className="form-field">
        <label htmlFor="reconcile-amount" className="form-label">
          {asset.name}의 {label}
        </label>
        <input
          id="reconcile-amount"
          type="number"
          min={0}
          className="input-number"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          aria-required="true"
          autoFocus
        />
        <p className="form-hint">
          지금 기록으로 계산한 금액은 {won(currentBalance)}이에요. 저장하면 오늘까지의 기록은 이 금액에 들어 있다고 보고, 내일
          기록부터 다시 더해요.
        </p>
      </div>
      <div className="form-actions">
        <button type="submit" className="btn-primary" disabled={reconcile.isPending}>
          {reconcile.isPending ? "저장 중..." : "맞추기"}
        </button>
      </div>
    </form>
  );
}
