import { useMemo, useState } from "react";
import type { StockQuotes } from "@/api/stockPrice";
import { valuateHolding } from "@/lib/stockValuation";
import { usePortfolioTargets } from "@/api/hooks";
import { Modal } from "@/components/ui";
import { PortfolioTargetForm } from "@/components/forms";
import type { StockHolding } from "@/types/domain";

interface PortfolioAllocationChartsProps {
  holdings: StockHolding[];
  quotes: StockQuotes;
  pricesLoading: boolean;
}

interface AllocationRow {
  key: string;
  name: string;
  /** 현재 비중 (%). 시세·환율을 못 받으면 null */
  current: number | null;
  /** 목표 비중 (%). 설정하지 않았으면 null */
  target: number | null;
}

/**
 * 종목별 현재 비중과 목표 비중을 한 줄에 겹쳐 보여 준다.
 * 막대 = 현재 비중, 세로 눈금 = 목표 비중. 두 개의 도넛을 나란히 놓으면 같은 종목의 색이 달라지고
 * 차이를 읽기 어려워서, 같은 축 위에서 바로 비교하도록 했다.
 */
export function PortfolioAllocationCharts({ holdings, quotes, pricesLoading }: PortfolioAllocationChartsProps) {
  const { data: targets = [], isLoading: targetsLoading } = usePortfolioTargets();
  const [targetModalOpen, setTargetModalOpen] = useState(false);

  const rows: AllocationRow[] = useMemo(() => {
    const values = holdings.map((h) => ({
      key: `${h.market}:${h.symbol}`,
      name: h.name?.trim() ? h.name : h.symbol,
      value: valuateHolding(h, quotes).marketValueKRW,
    }));
    const total = values.reduce((s, v) => s + (v.value ?? 0), 0);
    const targetByKey = new Map(targets.map((t) => [`${t.market}:${t.symbol}`, Number(t.target_pct)]));
    const list: AllocationRow[] = values.map((v) => ({
      key: v.key,
      name: v.name,
      current: v.value != null && total > 0 ? (v.value / total) * 100 : null,
      target: targetByKey.get(v.key) ?? null,
    }));
    // 종목을 삭제해도 목표 비중은 따로 남는다. 목표 합계가 맞아 보이도록 보유하지 않은 목표도 0%로 보여 준다.
    const held = new Set(values.map((v) => v.key));
    for (const t of targets) {
      const key = `${t.market}:${t.symbol}`;
      if (held.has(key) || Number(t.target_pct) <= 0) continue;
      list.push({ key, name: t.symbol, current: 0, target: Number(t.target_pct) });
    }
    return list.sort((a, b) => (b.current ?? -1) - (a.current ?? -1));
  }, [holdings, quotes, targets]);

  if (holdings.length === 0) return null;

  const hasTargets = targets.length > 0;
  const scaleMax = Math.max(
    10,
    ...rows.map((r) => Math.max(r.current ?? 0, r.target ?? 0))
  );
  const pos = (pct: number) => `${(pct / scaleMax) * 100}%`;

  return (
    <section className="allocation" aria-labelledby="allocation-title">
      <header className="section-head allocation-head">
        <h2 id="allocation-title">종목 비중</h2>
        <button type="button" className="btn-secondary" onClick={() => setTargetModalOpen(true)}>
          {hasTargets ? "목표 비중 수정" : "목표 비중 정하기"}
        </button>
      </header>

      <div className="allocation-card">
        <ul className="allocation-legend" aria-label="범례">
          <li>
            <span className="allocation-swatch-bar" aria-hidden /> 현재 비중
          </li>
          {hasTargets && (
            <li>
              <span className="allocation-swatch-tick" aria-hidden /> 목표 비중
            </li>
          )}
        </ul>

        {pricesLoading || targetsLoading ? (
          <p className="allocation-empty">시세를 불러오는 중…</p>
        ) : (
          <ul className="allocation-rows">
            {rows.map((r) => {
              const diff = r.current != null && r.target != null ? r.current - r.target : null;
              return (
                <li key={r.key}>
                  <span className="allocation-name">{r.name}</span>
                  <div className="allocation-track" aria-hidden>
                    {r.current != null && <div className="allocation-bar" style={{ width: pos(r.current) }} />}
                    {r.target != null && <div className="allocation-tick" style={{ left: pos(r.target) }} />}
                  </div>
                  <span className="allocation-figures">
                    <strong>{r.current != null ? `${r.current.toFixed(1)}%` : "시세 없음"}</strong>
                    {r.target != null && (
                      <span className="allocation-target">
                        목표 {r.target.toFixed(1)}%
                        {diff != null && Math.abs(diff) >= 0.05 && (
                          <>
                            {" "}
                            ({diff > 0 ? "+" : "−"}
                            {Math.abs(diff).toFixed(1)}%p)
                          </>
                        )}
                      </span>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        {!hasTargets && !targetsLoading && (
          <p className="allocation-hint">
            목표 비중을 정하면 종목마다 지금 비중과의 차이를 함께 보여 드려요.
          </p>
        )}
      </div>

      <Modal open={targetModalOpen} onClose={() => setTargetModalOpen(false)} title="목표 비중 정하기">
        <PortfolioTargetForm
          holdings={holdings}
          existingTargets={targets}
          onSuccess={() => setTargetModalOpen(false)}
        />
      </Modal>
    </section>
  );
}
