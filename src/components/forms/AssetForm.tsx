import { useState } from "react";
import { useAssets, useCategories, useCreateAsset, useSavingsGoals, useUpdateAsset } from "@/api/hooks";
import { Select, type SelectOption } from "@/components/ui";
import type { AssetWithCategory } from "@/types/domain";
import type { AssetKind } from "@/types/database";
import { toLocalDateKey } from "@/lib/date";
import { assetKindOf } from "@/lib/assetBalance";
import {
  DEFAULT_CARD_CYCLE,
  cyclePeriodFor,
  isValidCardCycle,
  monthDayLabel,
  nextBillingDate,
} from "@/lib/cardCycle";

export interface AssetFormProps {
  initialData?: AssetWithCategory | null;
  /** 계좌·카드 수정 시 지금 계산된 잔액(카드는 갚을 돈). 금액 칸 초기값으로 쓴다. */
  currentBalance?: number;
  /** 새 자산의 처음 종류 (자산 화면의 탭에 맞춘다) */
  defaultKind?: AssetKind;
  onSuccess?: () => void;
}

const KIND_OPTIONS: SelectOption<AssetKind>[] = [
  { value: "manual", label: "직접 입력" },
  { value: "account", label: "입출금 계좌 (잔액 자동 계산)" },
  { value: "savings", label: "저축 계좌 (예금·적금·파킹통장)" },
  { value: "card", label: "카드 (갚을 돈 자동 계산)" },
];

const OFFSET_OPTIONS: SelectOption<string>[] = [
  { value: "0", label: "결제일과 같은 달" },
  { value: "1", label: "결제일 전달" },
  { value: "2", label: "결제일 전전달" },
];

const DAY_OPTIONS: SelectOption<string>[] = Array.from({ length: 31 }, (_, i) => ({
  value: String(i + 1),
  label: `${i + 1}일`,
}));

const CYCLE_END_OPTIONS: SelectOption<string>[] = [{ value: "0", label: "말일" }, ...DAY_OPTIONS];

const AMOUNT_LABEL: Record<AssetKind, string> = {
  manual: "금액",
  account: "현재 잔액",
  savings: "현재 잔액",
  card: "현재 갚을 돈",
};

export function AssetForm({ initialData, currentBalance, defaultKind, onSuccess }: AssetFormProps) {
  const isEdit = Boolean(initialData?.id);
  const initialKind: AssetKind = initialData
    ? assetKindOf(initialData)
    : defaultKind && KIND_OPTIONS.some((o) => o.value === defaultKind)
      ? defaultKind
      : "manual";
  const initialAmount =
    initialKind !== "manual" && currentBalance != null ? currentBalance : initialData?.amount;
  const initialAmountText = initialAmount != null ? String(initialAmount) : "";

  const [name, setName] = useState<string>(initialData?.name ?? "");
  const [kind, setKind] = useState<AssetKind>(initialKind);
  const [amount, setAmount] = useState<string>(initialAmountText);
  const [categoryId, setCategoryId] = useState<string | null>(initialData?.category_id ?? null);
  const [payAccountId, setPayAccountId] = useState<string | null>(initialData?.pay_account_id ?? null);
  const [billingDay, setBillingDay] = useState<string>(String(initialData?.billing_day ?? 14));
  const [cycleEndDay, setCycleEndDay] = useState<string>(
    String(initialData?.cycle_end_day ?? DEFAULT_CARD_CYCLE.cycleEndDay)
  );
  const [cycleEndOffset, setCycleEndOffset] = useState<string>(
    String(initialData?.cycle_end_month_offset ?? DEFAULT_CARD_CYCLE.cycleEndMonthOffset)
  );
  const [validationError, setValidationError] = useState<string | null>(null);

  const { data: categories = [] } = useCategories();
  const { data: assets = [] } = useAssets();
  const { data: goals = [] } = useSavingsGoals();
  const [savingsGoalId, setSavingsGoalId] = useState<string | null>(initialData?.savings_goal_id ?? null);
  const goalOptions: SelectOption[] = [
    { value: "", label: "연결 안 함" },
    ...goals.map((g) => ({ value: g.id, label: g.name })),
  ];
  const createAsset = useCreateAsset();
  const updateAsset = useUpdateAsset();

  const categoryOptions: SelectOption[] = categories
    .filter((c) => c.type === "asset")
    .map((c) => ({ value: c.id, label: c.name }));
  // 이 계좌로 결제하는 카드가 있으면 종류를 바꿀 수 없다 (바꾸면 그 카드의 자동 결제가 멈춘다)
  const cardsPayingFromThis =
    isEdit && initialKind === "account"
      ? assets.filter((a) => assetKindOf(a) === "card" && a.pay_account_id === initialData?.id)
      : [];
  const kindLocked = cardsPayingFromThis.length > 0;

  const payAccountOptions: SelectOption[] = assets
    .filter((a) => assetKindOf(a) === "account" && a.id !== initialData?.id)
    .map((a) => ({ value: a.id, label: a.name }));

  const cycle = {
    billingDay: Number(billingDay),
    cycleEndDay: Number(cycleEndDay),
    cycleEndMonthOffset: Number(cycleEndOffset),
  };
  const cycleValid = isValidCardCycle(cycle);
  const preview = (() => {
    if (kind !== "card" || !cycleValid) return null;
    const next = nextBillingDate(toLocalDateKey(new Date()), cycle.billingDay);
    const period = cyclePeriodFor(next, cycle);
    return `다음 결제일은 ${monthDayLabel(next)}, ${monthDayLabel(period.start)} ~ ${monthDayLabel(period.end)} 사용분을 내요.`;
  })();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);

    const amountNum = Number(amount);
    if (!name.trim()) {
      setValidationError("자산명을 입력하세요.");
      return;
    }
    if (!amount.trim() || Number.isNaN(amountNum) || amountNum < 0) {
      setValidationError(`${AMOUNT_LABEL[kind]}을 0 이상의 숫자로 입력하세요.`);
      return;
    }
    if (kindLocked && kind !== initialKind) {
      setValidationError("카드의 결제 계좌로 쓰는 계좌는 종류를 바꿀 수 없어요.");
      return;
    }
    if (kind === "card" && !cycleValid) {
      setValidationError("이용 기간이 결제일보다 먼저 끝나도록 정해 주세요.");
      return;
    }

    const cardFields =
      kind === "card"
        ? {
            pay_account_id: payAccountId || null,
            billing_day: cycle.billingDay,
            cycle_end_day: cycle.cycleEndDay,
            cycle_end_month_offset: cycle.cycleEndMonthOffset,
          }
        : { pay_account_id: null, billing_day: null, cycle_end_day: null, cycle_end_month_offset: null };
    // 저축 목표는 저축 계좌만 연결할 수 있다 (DB CHECK와 같음)
    const goalField = { savings_goal_id: kind === "savings" ? savingsGoalId || null : null };

    try {
      if (isEdit && initialData?.id) {
        // 계좌·카드는 금액을 바꾸거나 종류를 바꾸면 오늘을 기준일로 다시 잡는다
        const rebase = kind !== "manual" && (kind !== initialKind || amount.trim() !== initialAmountText);
        await updateAsset.mutateAsync({
          id: initialData.id,
          payload: {
            name: name.trim(),
            kind,
            category_id: categoryId || null,
            ...cardFields,
            ...goalField,
            ...(kind === "manual" ? { amount: amountNum } : {}),
            ...(rebase ? { amount: amountNum, updated_at: toLocalDateKey(new Date()) } : {}),
          },
        });
      } else {
        await createAsset.mutateAsync({
          name: name.trim(),
          kind,
          amount: amountNum,
          category_id: categoryId || null,
          ...cardFields,
          ...goalField,
        });
      }
      onSuccess?.();
    } catch {
      // Error is available on createAsset.error / updateAsset.error
    }
  };

  const errorMessage =
    validationError ??
    (createAsset.error as Error | null)?.message ??
    (updateAsset.error as Error | null)?.message ??
    null;
  const isPending = createAsset.isPending || updateAsset.isPending;
  const errorId = "asset-form-error";

  return (
    <form onSubmit={handleSubmit} aria-describedby={errorMessage ? errorId : undefined}>
      {errorMessage && (
        <div id={errorId} className="error-alert" role="alert" aria-live="assertive" style={{ marginBottom: "1rem" }}>
          {errorMessage}
        </div>
      )}
      <div className="form-field">
        <label htmlFor="asset-name" className="form-label">
          자산명 *
        </label>
        <input
          id="asset-name"
          type="text"
          className="input-text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="자산명"
          aria-required="true"
          aria-invalid={!!errorMessage}
        />
      </div>
      <div className="form-field">
        <span className="form-label">종류</span>
        <Select<AssetKind>
          options={KIND_OPTIONS}
          value={kind}
          onChange={(v) => v && setKind(v)}
          placeholder="종류"
          disabled={kindLocked}
        />
        {kindLocked && (
          <p className="form-hint">
            {cardsPayingFromThis.map((c) => c.name).join(", ")} 카드의 결제 계좌라서 종류를 바꿀 수 없어요. 먼저 카드의
            결제 계좌를 바꿔 주세요.
          </p>
        )}
        {kind !== "manual" && (
          <p className="form-hint">
            {kind === "account"
              ? "체크카드·계좌이체·카드 대금처럼 생활비가 드나드는 통장이에요. 연결한 수입·지출·이체로 잔액을 계산해요."
              : kind === "savings"
                ? "모으는 돈을 넣는 통장이에요. 지출 결제 수단과 카드 결제 계좌로는 고를 수 없어요. 이체로 넣고 뺀 돈과 이자(수입)로 잔액을 계산해요."
                : "카드로 쓴 지출이 갚을 돈으로 쌓이고, 결제일에 결제 계좌에서 자동으로 빠져나가요."}{" "}
            저장한 날이 기준일이 되고, 그날 기록은 이 금액에 이미 들어 있다고 봐요.
          </p>
        )}
      </div>
      <div className="form-field">
        <label htmlFor="asset-amount" className="form-label">
          {AMOUNT_LABEL[kind]} *
        </label>
        <input
          id="asset-amount"
          type="number"
          min={0}
          className="input-number"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder={AMOUNT_LABEL[kind]}
          aria-required="true"
          aria-invalid={!!errorMessage}
        />
      </div>
      {kind === "savings" && goals.length > 0 && (
        <div className="form-field">
          <span className="form-label">저축 목표</span>
          <Select
            options={goalOptions}
            value={savingsGoalId ?? ""}
            onChange={(v) => setSavingsGoalId(v || null)}
            placeholder="저축 목표 선택 (선택)"
          />
          <p className="form-hint">연결하면 이 계좌 잔액이 목표의 모은 금액에 더해져요.</p>
        </div>
      )}
      {isEdit && initialKind === "savings" && kind !== "savings" && initialData?.savings_goal_id && (
        <p className="form-hint tag-warning" role="status">
          저축 계좌가 아니게 되면 저축 목표 연결이 풀려요.
        </p>
      )}
      {kind === "card" && (
        <>
          <div className="form-field">
            <span className="form-label">결제 계좌</span>
            <Select
              options={payAccountOptions}
              value={payAccountId}
              onChange={setPayAccountId}
              placeholder={payAccountOptions.length ? "결제 계좌 선택" : "먼저 계좌를 추가해 주세요"}
              disabled={payAccountOptions.length === 0}
            />
          </div>
          <div className="form-field">
            <span className="form-label">결제일</span>
            <Select options={DAY_OPTIONS} value={billingDay} onChange={(v) => v && setBillingDay(v)} placeholder="결제일" />
          </div>
          <div className="form-field">
            <span className="form-label">이용 기간이 끝나는 날</span>
            <div className="filter-row" style={{ marginBottom: 0 }}>
              <Select options={OFFSET_OPTIONS} value={cycleEndOffset} onChange={(v) => v && setCycleEndOffset(v)} placeholder="달" />
              <Select options={CYCLE_END_OPTIONS} value={cycleEndDay} onChange={(v) => v && setCycleEndDay(v)} placeholder="날" />
            </div>
            <p className="form-hint" aria-live="polite">
              {preview ?? "이용 기간은 결제일보다 먼저 끝나야 해요."}
            </p>
          </div>
        </>
      )}
      <div className="form-field">
        <span className="form-label">카테고리</span>
        <Select
          options={categoryOptions}
          value={categoryId}
          onChange={setCategoryId}
          placeholder="카테고리 선택 (선택)"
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
