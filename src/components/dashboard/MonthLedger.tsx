import { useMemo } from "react";
import ReactECharts from "echarts-for-react";
import type { EChartsOption } from "echarts";
import { getLedgerPalette, signedWon, won } from "./ledgerPalette";

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

interface MonthLedgerProps {
  /** 이번 달 1일 ~ 오늘 지출 */
  expenses: { occurred_at: string; amount: number }[];
  totalIncome: number;
  /** 이번 달에 해당하는 월 예산 합계 (없으면 0) */
  monthBudget: number;
  isDark: boolean;
  today?: Date;
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

/**
 * 대시보드 첫 화면: 이번 달을 통장 한 장처럼 보여 준다.
 * 문장으로 현재 상태를 말하고, 아래 그래프로 날짜별 누적 지출과 예산 속도를 비교한다.
 */
export function MonthLedger({ expenses, totalIncome, monthBudget, isDark, today = new Date() }: MonthLedgerProps) {
  const p = getLedgerPalette(isDark);
  const year = today.getFullYear();
  const month = today.getMonth();
  const day = today.getDate();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const daysLeft = daysInMonth - day + 1;

  const { cumulative, spent } = useMemo(() => {
    // 조회 범위가 시간대 차이로 지난달 마지막 날을 포함할 수 있으므로 연·월까지 확인한다.
    // 합계는 그래프와 같게 1일~오늘까지만 더한다.
    const monthKey = `${year}-${String(month + 1).padStart(2, "0")}`;
    const perDay = new Array<number>(daysInMonth).fill(0);
    for (const e of expenses) {
      if (e.occurred_at.slice(0, 7) !== monthKey) continue;
      const d = Number(e.occurred_at.slice(8, 10));
      if (d >= 1 && d <= day) perDay[d - 1] = (perDay[d - 1] ?? 0) + Number(e.amount);
    }
    let run = 0;
    const cum = perDay.map((v, i) => {
      run += v;
      return i < day ? run : null;
    });
    return { cumulative: cum, spent: run };
  }, [expenses, year, month, daysInMonth, day]);

  const hasBudget = monthBudget > 0;
  const remaining = monthBudget - spent;
  const over = hasBudget && remaining < 0;
  const net = totalIncome - spent;
  const dailyAllowance = hasBudget && !over ? remaining / daysLeft : 0;

  const option: EChartsOption = useMemo(() => {
    const days = Array.from({ length: daysInMonth }, (_, i) => `${i + 1}일`);
    const series: EChartsOption["series"] = [
      {
        name: "누적 지출",
        type: "line",
        data: cumulative,
        showSymbol: false,
        symbolSize: 8,
        lineStyle: { width: 2, color: p.minus },
        itemStyle: { color: p.minus },
        areaStyle: { color: p.minus, opacity: 0.08 },
        endLabel: {
          show: spent > 0,
          formatter: () => won(spent),
          color: p.ink,
          fontSize: 12,
          fontWeight: 600,
          distance: 8,
        },
        z: 3,
      },
    ];
    if (hasBudget) {
      series.push({
        name: "예산 속도",
        type: "line",
        data: days.map((_, i) => Math.round((monthBudget * (i + 1)) / daysInMonth)),
        showSymbol: false,
        symbolSize: 8,
        lineStyle: { width: 1.5, type: [4, 4], color: p.pace },
        itemStyle: { color: p.pace },
        z: 2,
      });
    }
    return {
      animation: !prefersReducedMotion(),
      animationDuration: 900,
      grid: { top: 12, right: 96, bottom: 28, left: 8, containLabel: true },
      tooltip: {
        trigger: "axis",
        backgroundColor: p.surface,
        borderColor: p.rule,
        textStyle: { color: p.ink, fontSize: 12 },
        axisPointer: { type: "line", lineStyle: { color: p.inkSoft, width: 1 } },
        valueFormatter: (v) => (typeof v === "number" ? won(v) : "–"),
      },
      xAxis: {
        type: "category",
        data: days,
        boundaryGap: false,
        axisLine: { lineStyle: { color: p.rule } },
        axisTick: { show: false },
        axisLabel: {
          color: p.inkSoft,
          fontSize: 11,
          // 1일·오늘·말일은 항상, 7일 단위 눈금은 오늘·말일과 겹치지 않을 때만
          interval: (i: number) =>
            i === 0 ||
            i === day - 1 ||
            i === daysInMonth - 1 ||
            ((i + 1) % 7 === 0 && Math.abs(i - (day - 1)) > 4 && daysInMonth - 1 - i > 4),
        },
      },
      yAxis: {
        type: "value",
        splitNumber: 3,
        axisLabel: {
          color: p.inkSoft,
          fontSize: 11,
          formatter: (v: number) => (v >= 10000 ? `${Math.round(v / 10000).toLocaleString("ko-KR")}만` : `${v}`),
        },
        splitLine: { lineStyle: { color: p.grid } },
      },
      series,
    };
  }, [cumulative, daysInMonth, day, hasBudget, monthBudget, p, spent]);

  return (
    <section className="month-ledger" aria-labelledby="month-ledger-date">
      <p className="month-ledger-date" id="month-ledger-date">
        {month + 1}월 {day}일 {WEEKDAYS[today.getDay()]}요일
      </p>

      <p className="month-ledger-sentence">
        이번 달 지금까지 <strong>{won(spent)}</strong>
        {!hasBudget && <>을 썼어요.</>}
        {hasBudget && !over && (
          <>
            을 썼고, 예산까지 <strong>{won(remaining)}</strong> 남았어요.
          </>
        )}
        {over && (
          <>
            을 써서, 예산을 <strong className="is-minus">{won(-remaining)}</strong> 넘었어요.
          </>
        )}
      </p>

      <p className="month-ledger-note">
        {hasBudget && !over && (
          <>
            남은 {daysLeft}일 동안 하루 {won(dailyAllowance)}씩 쓰면 예산에 맞아요.
          </>
        )}
        {over && <>이번 달 예산 {won(monthBudget)}을 다시 살펴보세요.</>}
        {!hasBudget && (
          <>
            이번 달 예산을 정하면 남은 금액과 하루 쓸 돈을 알려 드려요. <a href="#/budgets">예산 정하기</a>
          </>
        )}
      </p>

      <div className="month-ledger-chart">
        <ul className="month-ledger-legend" aria-label="그래프 범례">
          <li>
            <span className="swatch swatch-line" style={{ background: p.minus }} aria-hidden />
            누적 지출
          </li>
          {hasBudget && (
            <li>
              <span className="swatch swatch-dash" style={{ borderColor: p.pace }} aria-hidden />
              예산 속도 (월 {won(monthBudget)})
            </li>
          )}
        </ul>
        <ReactECharts
          option={option}
          notMerge
          style={{ height: 200, width: "100%" }}
          opts={{ renderer: "svg" }}
          aria-label={`${month + 1}월 날짜별 누적 지출 그래프`}
        />
      </div>

      <dl className="month-ledger-totals">
        <div>
          <dt>수입</dt>
          <dd className="is-plus">{won(totalIncome)}</dd>
        </div>
        <div>
          <dt>지출</dt>
          <dd className="is-minus">{won(spent)}</dd>
        </div>
        <div>
          <dt>남은 돈</dt>
          <dd className={net > 0 ? "is-plus" : net < 0 ? "is-minus" : undefined}>{signedWon(net)}</dd>
        </div>
      </dl>
    </section>
  );
}
