import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { supabase } from "@/lib/supabase";
import { useCategories, useSeedDefaultCategories } from "@/api/hooks";
import { useTheme } from "@/contexts/ThemeContext";
import { useAuthUser } from "@/hooks/useAuthUser";

interface NavItem {
  to: string;
  label: string;
  icon: string;
}

/** 사용자가 묻는 질문 단위로 묶은 메뉴. 설정은 맨 아래 따로 둔다. */
const NAV_GROUPS: { title: string; items: NavItem[] }[] = [
  {
    title: "한눈에",
    items: [
      { to: "/", label: "대시보드", icon: "chart" },
      { to: "/report", label: "리포트", icon: "report" },
    ],
  },
  {
    title: "기록",
    items: [
      { to: "/expenses", label: "지출", icon: "wallet" },
      { to: "/incomes", label: "수입", icon: "income" },
      { to: "/transfers", label: "이체", icon: "transfer" },
    ],
  },
  {
    title: "계획",
    items: [
      { to: "/budgets", label: "예산", icon: "budget" },
      { to: "/savings-goals", label: "저축 목표", icon: "goal" },
    ],
  },
  {
    title: "자산",
    items: [{ to: "/assets", label: "자산", icon: "asset" }],
  },
];

const SETTINGS_ITEM: NavItem = { to: "/settings", label: "설정", icon: "settings" };

// const pathToTitle: Record<string, string> = {
//   "/": "대시보드",
//   "/dashboard": "대시보드",
//   "/expenses": "지출",
//   "/incomes": "수입",
//   "/budgets": "예산",
//   "/assets": "자산",
//   "/stocks": "주식",
//   "/categories": "카테고리",
// };

// function getPageTitle(pathname: string): string {
//   return pathToTitle[pathname] ?? "대시보드";
// }

function NavIcon({ name }: { name: string }) {
  const className = "nav-icon";
  const stroke = "currentColor";
  const size = 20;
  switch (name) {
    case "chart":
      return (
        <svg
          className={className}
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          stroke={stroke}
          strokeWidth="2"
        >
          <path d="M3 3v18h18" />
          <path d="M18 17V9" />
          <path d="M13 17V5" />
          <path d="M8 17v-3" />
        </svg>
      );
    case "wallet":
      return (
        <svg
          className={className}
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          stroke={stroke}
          strokeWidth="2"
        >
          <rect x="1" y="4" width="22" height="16" rx="2" ry="2" />
          <path d="M1 10h22" />
        </svg>
      );
    case "income":
      return (
        <svg
          className={className}
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          stroke={stroke}
          strokeWidth="2"
        >
          <path d="M12 19V5" />
          <path d="M5 12l7-7 7 7" />
        </svg>
      );
    case "budget":
      return (
        <svg
          className={className}
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          stroke={stroke}
          strokeWidth="2"
        >
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <path d="M14 2v6h6" />
          <path d="M16 13H8" />
          <path d="M16 17H8" />
          <path d="M10 9H8" />
        </svg>
      );
    case "asset":
      return (
        <svg
          className={className}
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          stroke={stroke}
          strokeWidth="2"
        >
          <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
        </svg>
      );
    case "stock":
      return (
        <svg
          className={className}
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          stroke={stroke}
          strokeWidth="2"
        >
          <polyline points="22 6 13.5 14.5 8.5 9.5 2 18" />
          <path d="M16 6h6v6" />
        </svg>
      );
    case "transfer":
      return (
        <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth="2">
          <path d="M4 8h14l-4-4" />
          <path d="M20 16H6l4 4" />
        </svg>
      );
    case "category":
      return (
        <svg
          className={className}
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          stroke={stroke}
          strokeWidth="2"
        >
          <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
        </svg>
      );
    case "goal":
      return (
        <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth="2">
          <circle cx="12" cy="12" r="9" />
          <circle cx="12" cy="12" r="5" />
          <circle cx="12" cy="12" r="1" />
        </svg>
      );
    case "report":
      return (
        <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth="2">
          <path d="M6 2h9l5 5v15H6z" />
          <path d="M15 2v5h5" />
          <path d="M9 17v-3M12 17v-6M15 17v-2" />
        </svg>
      );
    case "settings":
      return (
        <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth="2">
          <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" />
          <circle cx="16" cy="6" r="2" />
          <circle cx="10" cy="12" r="2" />
          <circle cx="18" cy="18" r="2" />
        </svg>
      );
    case "logout":
      return (
        <svg
          className={className}
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          stroke={stroke}
          strokeWidth="2"
        >
          <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
          <polyline points="16 17 21 12 16 7" />
          <line x1="21" y1="12" x2="9" y2="12" />
        </svg>
      );
    default:
      return null;
  }
}

interface LayoutProps {
  children: ReactNode;
}

export function Layout({ children }: LayoutProps) {
  const location = useLocation();
  const { theme, toggleTheme } = useTheme();
  const [navOpen, setNavOpen] = useState(false);
  const user = useAuthUser();
  const { data: categories = [], isSuccess: categoriesLoaded } = useCategories();
  const seedCategories = useSeedDefaultCategories();
  const hasTriedSeed = useRef(false);

  useEffect(() => {
    if (!categoriesLoaded || categories.length > 0 || hasTriedSeed.current || seedCategories.isPending) return;
    hasTriedSeed.current = true;
    seedCategories.mutate();
  }, [categoriesLoaded, categories.length, seedCategories.isPending, seedCategories]);

  const closeNav = () => setNavOpen(false);

  return (
    <div className="app-shell">
      <div
        className={`app-nav-backdrop ${navOpen ? "open" : ""}`}
        onClick={closeNav}
        onKeyDown={(e) => e.key === "Escape" && closeNav()}
        role="button"
        tabIndex={-1}
        aria-hidden
      />
      {/* 사이드바는 닫힐 때 transform으로 밀려나고, 그 안의 fixed 요소도 같이 밀려난다. 그래서 여는 버튼은 nav 밖에 둔다. */}
      <button
        type="button"
        className="app-nav-toggle"
        onClick={() => setNavOpen((o) => !o)}
        aria-label="메뉴 열기"
        aria-controls="app-nav"
        aria-expanded={navOpen}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
          <path d="M3 6h18M3 12h18M3 18h18" />
        </svg>
      </button>
      <nav id="app-nav" className={`app-nav ${navOpen ? "open" : ""}`} aria-label="메인 메뉴">
        <div className="app-nav-brand">
          <span className="app-nav-brand-icon" aria-hidden>
            장
          </span>
          <span className="app-nav-brand-text">자산관리</span>
          <button
            type="button"
            className="app-nav-close"
            onClick={() => setNavOpen(false)}
            aria-label="메뉴 닫기"
            aria-expanded={navOpen}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden
            >
              <path d="M18 6L6 18" />
              <path d="M6 6l12 12" />
            </svg>
          </button>
        </div>
        <ul className="app-nav-list">
          {NAV_GROUPS.map((group) => (
            <li key={group.title} className="nav-group">
              <span className="nav-group-title" id={`nav-group-${group.title}`}>
                {group.title}
              </span>
              <ul aria-labelledby={`nav-group-${group.title}`}>
                {group.items.map(({ to, label, icon }) => (
                  <li key={to}>
                    <Link
                      to={to}
                      onClick={closeNav}
                      className={location.pathname === to ? "active" : ""}
                      aria-current={location.pathname === to ? "page" : undefined}
                    >
                      <NavIcon name={icon} />
                      {label}
                    </Link>
                  </li>
                ))}
              </ul>
            </li>
          ))}
          <li className="nav-divider">
            <Link
              to={SETTINGS_ITEM.to}
              onClick={closeNav}
              className={location.pathname === SETTINGS_ITEM.to ? "active" : ""}
              aria-current={location.pathname === SETTINGS_ITEM.to ? "page" : undefined}
            >
              <NavIcon name={SETTINGS_ITEM.icon} />
              {SETTINGS_ITEM.label}
            </Link>
          </li>
          <li className="nav-logout">
            <button
              type="button"
              onClick={() => {
                closeNav();
                supabase.auth.signOut();
              }}
            >
              <NavIcon name="logout" />
              로그아웃
            </button>
          </li>
        </ul>
      </nav>
      <main className="app-main">
        <header className="app-header">
          {/* <h2 className="app-header-title">{getPageTitle(location.pathname)}</h2> */}
          <div className="app-header-actions">
            {user?.is_anonymous && (
              <Link to="/settings" className="trial-badge" title="이메일을 연결하면 데이터를 유지한 채 정식 계정으로 전환됩니다">
                체험 계정 · 정식 계정으로 전환
              </Link>
            )}
            <button
              type="button"
              className={`theme-toggle ${theme === "light" ? "active" : ""}`}
              onClick={toggleTheme}
              aria-label="라이트 모드"
              title="라이트 모드"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="5" />
                <path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" />
              </svg>
            </button>
            <button
              type="button"
              className={`theme-toggle ${theme === "dark" ? "active" : ""}`}
              onClick={toggleTheme}
              aria-label="다크 모드"
              title="다크 모드"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
              </svg>
            </button>
          </div>
        </header>
        {children}
      </main>
    </div>
  );
}
