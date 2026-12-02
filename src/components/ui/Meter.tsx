interface MeterProps {
  /** 0~무한대 % (100 초과 가능) */
  percent: number;
  /** 스크린리더용 이름. 예: "식비 예산 사용률" */
  label: string;
  /** "usage": 80% 넘으면 주의, 100% 넘으면 초과로 표시. "progress": 항상 중립색 */
  kind?: "usage" | "progress";
}

/** 표 안에 들어가는 얇은 막대 + 퍼센트. */
export function Meter({ percent, label, kind = "progress" }: MeterProps) {
  const safe = Number.isFinite(percent) ? Math.max(0, percent) : 0;
  const state = kind === "usage" ? (safe > 100 ? "is-over" : safe > 80 ? "is-warn" : "") : "";
  return (
    <div className={`meter ${state}`.trim()}>
      <div
        className="meter-track"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(Math.min(safe, 100))}
        aria-valuetext={`${Math.round(safe)}%`}
      >
        <div className="meter-fill" style={{ width: `${Math.min(safe, 100)}%` }} />
      </div>
      <span className="meter-label">{Math.round(safe)}%</span>
    </div>
  );
}
