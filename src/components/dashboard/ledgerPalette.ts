/**
 * 대시보드 차트 색. CSS 토큰(--ledger-*)과 같은 값을 ECharts에 넘기기 위해 JS로도 둔다.
 * 빨강 = 플러스(수입·이익), 파랑 = 마이너스(지출·손실) — 국내 금융 관례.
 * 두 색은 dataviz 검증 스크립트로 라이트/다크 각각 색각 이상 구분(ΔE ≥ 8)과 3:1 대비를 통과했다.
 */
export interface LedgerPalette {
  ink: string;
  inkSoft: string;
  rule: string;
  grid: string;
  plus: string;
  minus: string;
  neutral: string;
  pace: string;
  surface: string;
}

const light: LedgerPalette = {
  ink: "#1E2B2F",
  inkSoft: "#5B6B6E",
  rule: "#CBD6C9",
  grid: "#E3E9E1",
  plus: "#B8362A",
  minus: "#2B5A9E",
  neutral: "#3E5A5E",
  pace: "#8A9A8C",
  surface: "#FFFFFF",
};

const dark: LedgerPalette = {
  ink: "#E3EBE3",
  inkSoft: "#98A8A6",
  rule: "#2E3D3F",
  grid: "#2A3638",
  plus: "#E06A5A",
  minus: "#6E98DE",
  neutral: "#8FB3B0",
  pace: "#6F807A",
  surface: "#1E2A2C",
};

export function getLedgerPalette(isDark: boolean): LedgerPalette {
  return isDark ? dark : light;
}

export function won(value: number): string {
  return `${Math.round(value).toLocaleString("ko-KR")}원`;
}

export function signedWon(value: number): string {
  if (value === 0) return won(0);
  return `${value > 0 ? "+" : "−"}${won(Math.abs(value))}`;
}
