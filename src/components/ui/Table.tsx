import type { ReactNode } from "react";

export interface Column<T> {
  key: string;
  header: string;
  render?: (row: T) => ReactNode;
  sortable?: boolean;
  /** 금액·수량 등 숫자 열은 "right" */
  align?: "left" | "right" | "center";
  /** 긴 글(이름·메모 등): 좁은 화면에서도 단어 단위로 줄바꿈한다. 나머지 열은 한 줄로 유지한다 */
  wrap?: boolean;
}

function cellClass<T>(col: Column<T>): string | undefined {
  const names = [col.align && col.align !== "left" ? `align-${col.align}` : "", col.wrap ? "cell-wrap" : ""].filter(Boolean);
  return names.length ? names.join(" ") : undefined;
}

interface TableProps<T> {
  columns: Column<T>[];
  data: T[];
  loading?: boolean;
  emptyMessage?: string;
  onSort?: (key: string) => void;
  sortKey?: string | null;
  sortDirection?: "asc" | "desc";
  onRowClick?: (row: T) => void;
  getRowKey: (row: T) => string;
}

export function Table<T>({
  columns,
  data,
  loading = false,
  emptyMessage = "데이터가 없습니다.",
  onSort,
  sortKey = null,
  sortDirection = "asc",
  onRowClick,
  getRowKey,
}: TableProps<T>) {
  if (loading) {
    return (
      <div className="table-wrap table-loading" aria-busy="true">
        불러오는 중…
      </div>
    );
  }

  if (data.length === 0) {
    return (
      <div className="table-wrap table-empty">{emptyMessage}</div>
    );
  }

  return (
    <div className="table-wrap">
      <div className="table-wrap-inner">
        <table className="table-theme">
          <thead>
            <tr>
              {columns.map((col) => {
                const isSorted = col.sortable && sortKey === col.key;
                const ariaSort: "ascending" | "descending" | "none" | undefined = col.sortable
                  ? isSorted
                    ? sortDirection === "asc"
                      ? "ascending"
                      : "descending"
                    : "none"
                  : undefined;
                return (
                  <th
                    key={col.key}
                    scope="col"
                    aria-sort={ariaSort}
                    className={cellClass(col)}
                  >
                    {col.sortable && onSort ? (
                      <button
                        type="button"
                        className="table-sort-header"
                        onClick={() => onSort(col.key)}
                        aria-label={
                          isSorted
                            ? `${col.header} ${
                                sortDirection === "asc" ? "오름차순" : "내림차순"
                              } 정렬됨. 정렬 변경하려면 클릭`
                            : `${col.header} 정렬`
                        }
                      >
                        {col.header}
                        {isSorted && (
                          <span className="table-sort-icon" aria-hidden="true">
                            {sortDirection === "asc" ? " ↑" : " ↓"}
                          </span>
                        )}
                      </button>
                    ) : (
                      col.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {data.map((row) => (
              <tr
                key={getRowKey(row)}
                style={{ cursor: onRowClick ? "pointer" : "default" }}
                onClick={() => onRowClick?.(row)}
              >
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={cellClass(col)}
                  >
                    {col.render ? col.render(row) : String((row as Record<string, unknown>)[col.key] ?? "")}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
