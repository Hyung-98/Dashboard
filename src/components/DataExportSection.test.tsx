import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

const downloadBlob = vi.fn();
const downloadCsv = vi.fn();
const buildExpenses = vi.fn();
const buildIncomes = vi.fn();

vi.mock("@/lib/csv", () => ({ downloadBlob: (...a: unknown[]) => downloadBlob(...a), downloadCsv: (...a: unknown[]) => downloadCsv(...a) }));
vi.mock("@/lib/dataExport", () => ({
  EXPORT_DATASETS: [
    { key: "expenses", label: "지출", filename: "지출.csv", build: () => buildExpenses() },
    { key: "incomes", label: "수입", filename: "수입.csv", build: () => buildIncomes() },
  ],
}));

const { DataExportSection } = await import("./DataExportSection");

describe("DataExportSection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    buildExpenses.mockResolvedValue({ csv: "e", count: 1200 });
    buildIncomes.mockResolvedValue({ csv: "i", count: 3 });
  });

  it("전체 내보내기는 모든 항목을 ZIP 하나로 내려받는다", async () => {
    render(<DataExportSection />);
    fireEvent.click(screen.getByRole("button", { name: "전체 내보내기 (ZIP)" }));

    await waitFor(() => expect(downloadBlob).toHaveBeenCalledTimes(1));
    const [blob, filename] = downloadBlob.mock.calls[0] as [Blob, string];
    expect(blob.type).toBe("application/zip");
    expect(filename).toMatch(/^MyMoneyBoard_\d{4}-\d{2}-\d{2}\.zip$/);
    expect(await screen.findByRole("status")).toHaveTextContent("2개 항목, 총 1,203건");
  });

  it("항목별 버튼은 해당 CSV만 내려받는다", async () => {
    render(<DataExportSection />);
    fireEvent.click(screen.getByRole("button", { name: "수입 CSV 내보내기" }));

    await waitFor(() => expect(downloadCsv).toHaveBeenCalledWith("i", expect.stringMatching(/^MyMoneyBoard_수입_/)));
    expect(buildExpenses).not.toHaveBeenCalled();
    expect(await screen.findByRole("status")).toHaveTextContent("수입 3건을 내보냈습니다.");
  });

  it("실패하면 오류를 보여 준다", async () => {
    buildExpenses.mockRejectedValue(new Error("permission denied"));
    render(<DataExportSection />);
    fireEvent.click(screen.getByRole("button", { name: "지출 CSV 내보내기" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("내보내기에 실패했습니다: permission denied");
  });
});
