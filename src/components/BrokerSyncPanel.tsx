import { useMemo } from "react";
import { useAssetBalances, useAssets, useBrokerStatus, useBrokerSync } from "@/api/hooks";
import { BrokerSyncError } from "@/api/broker";
import { BROKER_LABEL, BROKER_SECRET_NAMES, brokerErrorMessage, brokerWarningMessage } from "@/lib/brokerSync";
import { balanceMap, isBrokerCash } from "@/lib/assetBalance";
import { won } from "@/lib/format";
import type { BrokerId } from "@/types/database";

const BROKERS: BrokerId[] = ["nh", "toss"];

function timeLabel(iso: string): string {
  const d = new Date(iso);
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/**
 * 투자 탭의 증권 계좌 연동 영역.
 * 연동이 켜진 사용자(소유자)에게만 버튼이 보인다. 다른 사용자에게는 예수금이 없으면 아무것도 그리지 않는다.
 */
export function BrokerSyncPanel() {
  const { data: status } = useBrokerStatus();
  const sync = useBrokerSync();
  const { data: assets = [] } = useAssets();
  const { data: balanceRows = [] } = useAssetBalances();
  const balances = useMemo(() => balanceMap(balanceRows), [balanceRows]);
  const cashAssets = useMemo(() => assets.filter(isBrokerCash), [assets]);

  const enabled = status?.enabled === true;
  if (!enabled && cashAssets.length === 0) return null;

  const errorCode = sync.error instanceof BrokerSyncError ? sync.error.code : sync.error ? "upstream_error" : null;

  return (
    <section aria-labelledby="broker-sync-title" className="broker-sync">
      <header className="section-head">
        <h2 id="broker-sync-title">증권 계좌</h2>
        {enabled && (
          <div className="page-header-actions">
            {BROKERS.map((b) => {
              const info = status?.brokers?.[b];
              const supported = info?.supported !== false;
              const configured = info?.configured === true;
              const pending = sync.isPending && sync.variables === b;
              return (
                <button
                  key={b}
                  type="button"
                  className="btn-secondary"
                  disabled={!supported || !configured || sync.isPending}
                  title={!supported ? "준비 중이에요" : !configured ? "키가 등록되지 않았어요" : undefined}
                  onClick={() => sync.mutate(b)}
                >
                  {pending ? `${BROKER_LABEL[b]}에서 가져오는 중...` : `${BROKER_LABEL[b]}에서 가져오기`}
                  {!supported && " (준비 중)"}
                </button>
              );
            })}
          </div>
        )}
      </header>
      {enabled &&
        BROKERS.filter((b) => status?.brokers?.[b]?.supported !== false && status?.brokers?.[b]?.configured !== true).map((b) => (
          <p key={b} className="form-hint">
            {BROKER_LABEL[b]} 키가 등록되지 않았어요. Supabase 대시보드 → Edge Functions → Secrets에 {BROKER_SECRET_NAMES[b]}를
            등록해 주세요.
          </p>
        ))}
      {enabled && (
        <ul className="broker-sync-status">
          {BROKERS.map((b) => {
            const run = status?.lastRuns?.[b];
            if (!run) return null;
            return (
              <li key={b} className="cell-muted">
                {BROKER_LABEL[b]} 마지막 동기화: {timeLabel(run.started_at)} ·{" "}
                {run.status === "ok"
                  ? `${run.holdings_count ?? 0}종목`
                  : run.status === "error"
                    ? brokerErrorMessage(run.error_code)
                    : "진행 중"}
              </li>
            );
          })}
        </ul>
      )}
      {errorCode && (
        <p className="error-alert" role="alert">
          {brokerErrorMessage(errorCode)}
        </p>
      )}
      {sync.isSuccess && (
        <p className="form-hint" role="status">
          {sync.data.holdings}종목을 가져왔어요.
          {sync.data.warnings.map((w) => (
            <span key={w}> {brokerWarningMessage(w)}</span>
          ))}
        </p>
      )}
      {cashAssets.length > 0 && (
        <ul className="broker-cash-list" aria-label="증권 계좌 예수금">
          {cashAssets.map((a) => (
            <li key={a.id}>
              <span>{a.name}</span>
              <span className="cell-muted"> · {a.updated_at} 기준</span>
              <strong style={{ float: "right" }}>{won(balances.get(a.id)?.balance ?? Number(a.amount))}</strong>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
