import { Routes, Route, Navigate } from "react-router-dom";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { Layout } from "@/components/Layout";
import { Dashboard } from "@/pages/Dashboard";
import { Expenses } from "@/pages/Expenses";
import { Budgets } from "@/pages/Budgets";
import { Assets } from "@/pages/Assets";
import { Transfers } from "@/pages/Transfers";
import { Incomes } from "@/pages/Incomes";
import { SavingsGoals } from "@/pages/SavingsGoals";
import { Report } from "@/pages/Report";
import { Settings } from "@/pages/Settings";

function App() {
  return (
    <ErrorBoundary>
      <Layout>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="dashboard">
            <Route index element={<Dashboard />} />
            <Route path="*" element={<Dashboard />} />
          </Route>
          <Route path="/expenses" element={<Expenses />} />
          <Route path="/budgets" element={<Budgets />} />
          <Route path="/assets" element={<Assets />} />
          <Route path="/transfers" element={<Transfers />} />
          {/* 예전 주소: 주식은 자산의 투자 탭, 카테고리는 설정 안으로 옮겼다 */}
          <Route path="/stocks" element={<Navigate to="/assets?tab=invest" replace />} />
          <Route path="/categories" element={<Navigate to="/settings" replace state={{ scrollTo: "categories" }} />} />
          <Route path="/incomes" element={<Incomes />} />
          <Route path="/savings-goals" element={<SavingsGoals />} />
          <Route path="/report" element={<Report />} />
          <Route path="/settings" element={<Settings />} />
        </Routes>
      </Layout>
    </ErrorBoundary>
  );
}

export default App;
