import { useState } from "react";
import { downloadBlob, downloadCsv } from "@/lib/csv";
import { EXPORT_DATASETS, type ExportDataset } from "@/lib/dataExport";
import { todayInSeoul } from "@/lib/recurrence";
import { createZip } from "@/lib/zip";

/**
 * 설정 > 데이터 내보내기.
 * 화면 목록의 필터와 관계없이 내 데이터 전체를 CSV로 내려받는다.
 * 전체 내보내기는 항목별 CSV를 ZIP 하나로 묶는다.
 */
export function DataExportSection() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const run = async (key: string, task: () => Promise<string>) => {
    setBusy(key);
    setError(null);
    setMessage(null);
    try {
      setMessage(await task());
    } catch (err) {
      setError(err instanceof Error ? `내보내기에 실패했습니다: ${err.message}` : "내보내기에 실패했습니다.");
    } finally {
      setBusy(null);
    }
  };

  const exportOne = (ds: ExportDataset) =>
    run(ds.key, async () => {
      const { csv, count } = await ds.build();
      downloadCsv(csv, `MyMoneyBoard_${ds.label}_${todayInSeoul()}.csv`);
      return `${ds.label} ${count.toLocaleString()}건을 내보냈습니다.`;
    });

  const exportAll = () =>
    run("all", async () => {
      const results = await Promise.all(EXPORT_DATASETS.map(async (ds) => ({ ds, ...(await ds.build()) })));
      const zip = createZip(results.map(({ ds, csv }) => ({ name: ds.filename, content: csv })));
      downloadBlob(new Blob([zip], { type: "application/zip" }), `MyMoneyBoard_${todayInSeoul()}.zip`);
      const total = results.reduce((sum, r) => sum + r.count, 0);
      return `${results.length}개 항목, 총 ${total.toLocaleString()}건을 ZIP 파일로 내보냈습니다.`;
    });

  return (
    <section className="settings-section" style={{ marginBottom: "1.5rem" }}>
      <h2 style={{ fontSize: "1rem", marginBottom: "0.75rem" }}>데이터 내보내기</h2>
      <p style={{ marginBottom: "0.75rem" }}>
        입력한 데이터 전체를 CSV 파일로 내려받습니다. 엑셀이나 구글 스프레드시트에서 열 수 있습니다.
      </p>
      {error && (
        <div className="error-alert" role="alert" style={{ marginBottom: "1rem" }}>
          {error}
        </div>
      )}
      {message && (
        <div className="message-success" role="status" style={{ marginBottom: "1rem" }}>
          {message}
        </div>
      )}
      <div style={{ marginBottom: "0.75rem" }}>
        <button type="button" className="btn-primary" onClick={exportAll} disabled={busy !== null}>
          {busy === "all" ? "내보내는 중..." : "전체 내보내기 (ZIP)"}
        </button>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {EXPORT_DATASETS.map((ds) => (
          <button
            key={ds.key}
            type="button"
            className="btn-secondary"
            onClick={() => exportOne(ds)}
            disabled={busy !== null}
            aria-label={`${ds.label} CSV 내보내기`}
          >
            {busy === ds.key ? "내보내는 중..." : ds.label}
          </button>
        ))}
      </div>
    </section>
  );
}
