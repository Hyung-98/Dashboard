import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { Categories } from "@/pages/Categories";
import { useTheme } from "@/contexts/ThemeContext";
import { AccountSection } from "@/components/AccountSection";
import { DataExportSection } from "@/components/DataExportSection";
import {
  BUDGET_ALERT_KEY,
  DEFAULT_CHART_PERIOD_KEY,
  getBudgetAlertEnabled,
  getDefaultChartPeriod,
  type ChartPeriod,
} from "@/lib/settings";

export function Settings() {
  const { theme, setTheme } = useTheme();
  const location = useLocation();
  // 예전 카테고리 주소(#/categories)로 들어오면 카테고리 섹션으로 스크롤한다
  const scrollTo = (location.state as { scrollTo?: string } | null)?.scrollTo;
  useEffect(() => {
    if (scrollTo) document.getElementById(scrollTo)?.scrollIntoView?.({ block: "start" });
  }, [scrollTo]);
  const [budgetAlertEnabled, setBudgetAlertEnabledState] = useState(getBudgetAlertEnabled);
  const [defaultChartPeriod, setDefaultChartPeriodState] = useState<ChartPeriod>(getDefaultChartPeriod);

  const setBudgetAlertEnabled = (enabled: boolean) => {
    localStorage.setItem(BUDGET_ALERT_KEY, String(enabled));
    setBudgetAlertEnabledState(enabled);
  };

  const setDefaultChartPeriod = (period: ChartPeriod) => {
    localStorage.setItem(DEFAULT_CHART_PERIOD_KEY, period);
    setDefaultChartPeriodState(period);
  };

  return (
    <div>
      <header className="page-header">
        <h1>설정</h1>
      </header>

      <AccountSection />

      <section className="settings-section">
        <h2>테마</h2>
        <div className="settings-row">
          <label className="checkbox-label">
            <input
              type="radio"
              name="theme"
              checked={theme === "light"}
              onChange={() => setTheme("light")}
              aria-label="라이트"
            />
            라이트
          </label>
          <label className="checkbox-label">
            <input
              type="radio"
              name="theme"
              checked={theme === "dark"}
              onChange={() => setTheme("dark")}
              aria-label="다크"
            />
            다크
          </label>
        </div>
      </section>

      <section className="settings-section">
        <h2>알림</h2>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={budgetAlertEnabled}
            onChange={(e) => setBudgetAlertEnabled(e.target.checked)}
            aria-label="예산 초과 시 알림 표시"
          />
          예산 초과 시 대시보드·예산 페이지에 알림 표시
        </label>
      </section>

      <section className="settings-section">
        <h2>대시보드</h2>
        <div className="settings-row">
          <label htmlFor="settings-default-chart-period" className="form-label" style={{ marginBottom: 0 }}>
            기본 집계 단위
          </label>
          <select
            id="settings-default-chart-period"
            className="input-text"
            value={defaultChartPeriod}
            onChange={(e) => setDefaultChartPeriod(e.target.value as ChartPeriod)}
            style={{ width: "auto" }}
          >
            <option value="daily">일별</option>
            <option value="weekly">주별</option>
            <option value="monthly">월별</option>
            <option value="yearly">연별</option>
          </select>
        </div>
      </section>

      <section className="settings-section" id="categories">
        <Categories embedded />
      </section>

      <DataExportSection />
    </div>
  );
}
