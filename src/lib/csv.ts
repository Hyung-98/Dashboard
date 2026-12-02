export type CsvCell = string | number | null | undefined;

/**
 * 셀 하나를 CSV 형식으로 만든다.
 * - 쉼표·따옴표·줄바꿈이 있으면 따옴표로 감싼다.
 * - 문자열이 = + - @ 탭 CR로 시작하면 앞에 '를 붙인다. 메모 등에 들어간 값이 엑셀에서 수식으로 실행되지 않게 한다 (CSV injection).
 *   숫자 셀은 음수도 그대로 둔다.
 */
export function escapeCsvCell(value: CsvCell): string {
  if (value === null || value === undefined) return "";
  let str = typeof value === "number" ? String(value) : value;
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/** 머리글과 행으로 CSV 문자열을 만든다. 엑셀에서 한글이 깨지지 않도록 UTF-8 BOM을 붙인다. */
export function toCsv(headers: string[], rows: CsvCell[][]): string {
  const lines = [headers, ...rows].map((row) => row.map(escapeCsvCell).join(","));
  return "﻿" + lines.join("\r\n");
}

/** Blob을 파일로 내려받는다. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // 바로 해제하면 일부 브라우저에서 다운로드가 시작되기 전에 취소된다
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadCsv(csv: string, filename: string): void {
  downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8" }), filename);
}
