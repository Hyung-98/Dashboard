import { useState } from "react";
import { useCreateTransfer } from "@/api/hooks";
import { Select, type SelectOption } from "@/components/ui";
import { todayInSeoul } from "@/lib/recurrence";
import type { Asset } from "@/types/domain";

export interface TransferFormProps {
  /** 계좌·카드 자산 */
  assets: Pick<Asset, "id" | "name" | "kind" | "broker_source">[];
  onSuccess?: () => void;
}

/** 계좌·카드 사이 이체 (카드 대금, 적금 납입 등). 지출·수입 통계에는 들어가지 않는다. */
export function TransferForm({ assets, onSuccess }: TransferFormProps) {
  const [fromId, setFromId] = useState<string | null>(null);
  const [toId, setToId] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [occurredAt, setOccurredAt] = useState(todayInSeoul());
  const [memo, setMemo] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);
  const createTransfer = useCreateTransfer();

  const label = (a: Pick<Asset, "name" | "kind" | "broker_source">) =>
    a.kind === "card" ? `${a.name} (카드)` : a.kind === "savings" ? `${a.name} (저축)` : a.name;
  // 보내는 쪽은 입출금·저축 계좌. 저축에서 빼는 것도 허용하되 알린다.
  const fromOptions: SelectOption[] = assets
    .filter((a) => a.kind === "account" || a.kind === "savings")
    .map((a) => ({ value: a.id, label: label(a) }));
  const fromIsSavings = assets.find((a) => a.id === fromId)?.kind === "savings";
  const toOptions: SelectOption[] = assets.filter((a) => a.id !== fromId).map((a) => ({ value: a.id, label: label(a) }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);
    const amountNum = Number(amount);
    if (!fromId || !toId) {
      setValidationError("보내는 계좌와 받는 곳을 고르세요.");
      return;
    }
    if (fromId === toId) {
      setValidationError("보내는 계좌와 받는 곳이 같아요.");
      return;
    }
    if (!amount.trim() || Number.isNaN(amountNum) || amountNum <= 0) {
      setValidationError("금액을 0보다 큰 숫자로 입력하세요.");
      return;
    }
    if (!occurredAt) {
      setValidationError("날짜를 입력하세요.");
      return;
    }
    try {
      await createTransfer.mutateAsync({
        from_asset_id: fromId,
        to_asset_id: toId,
        amount: amountNum,
        occurred_at: occurredAt,
        memo: memo.trim() || null,
      });
      onSuccess?.();
    } catch {
      // createTransfer.error로 표시
    }
  };

  const errorMessage = validationError ?? (createTransfer.error as Error | null)?.message ?? null;
  const errorId = "transfer-form-error";

  return (
    <form onSubmit={handleSubmit} aria-describedby={errorMessage ? errorId : undefined}>
      {errorMessage && (
        <div id={errorId} className="error-alert" role="alert" aria-live="assertive" style={{ marginBottom: "1rem" }}>
          {errorMessage}
        </div>
      )}
      <div className="form-field">
        <span className="form-label">보내는 계좌 *</span>
        <Select options={fromOptions} value={fromId} onChange={setFromId} placeholder="계좌 선택" />
        {fromIsSavings && (
          <p className="form-hint tag-warning" role="status">
            저축 계좌에서 꺼내요. 모은 돈과 연결된 저축 목표의 진행률이 그만큼 줄어들어요.
          </p>
        )}
      </div>
      <div className="form-field">
        <span className="form-label">받는 곳 *</span>
        <Select options={toOptions} value={toId} onChange={setToId} placeholder="계좌·카드 선택" />
        <p className="form-hint">카드를 고르면 카드 대금을 미리 낸 것으로 계산해요.</p>
      </div>
      <div className="form-field">
        <label htmlFor="transfer-amount" className="form-label">
          금액 *
        </label>
        <input
          id="transfer-amount"
          type="number"
          min={1}
          className="input-number"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="금액"
          aria-required="true"
        />
      </div>
      <div className="form-field">
        <label htmlFor="transfer-date" className="form-label">
          날짜 *
        </label>
        <input
          id="transfer-date"
          type="date"
          className="input-text"
          value={occurredAt}
          onChange={(e) => setOccurredAt(e.target.value)}
          aria-required="true"
        />
      </div>
      <div className="form-field">
        <label htmlFor="transfer-memo" className="form-label">
          메모
        </label>
        <input
          id="transfer-memo"
          type="text"
          className="input-text"
          value={memo}
          onChange={(e) => setMemo(e.target.value)}
          placeholder="예: 적금 납입 (선택)"
        />
      </div>
      <p className="form-hint">이체는 지출·수입 통계와 예산에 들어가지 않아요.</p>
      <div className="form-actions">
        <button type="submit" className="btn-primary" disabled={createTransfer.isPending}>
          {createTransfer.isPending ? "저장 중..." : "이체 기록"}
        </button>
      </div>
    </form>
  );
}
