import { memo, useState } from "react";
import type { ReportCell, ReportColumn, ReportTable as ReportTableData } from "../../types";
import { Tooltip } from "../Tooltip";

// Generic client-sorted table for command reports (e.g. /usage, /metrics). Click a
// header to sort, again to flip. Numeric columns sort on `num` (missing sinks to
// the bottom regardless of direction); text columns sort on `text`.
export const ReportTable = memo(function ReportTable({ table }: { table: ReportTableData }) {
  const { columns, rows } = table;
  // Default: first numeric column descending (largest first), else column 0 asc.
  const firstNumeric = columns.findIndex((c) => c.numeric);
  const [sort, setSort] = useState<{ col: number; dir: "asc" | "desc" }>(
    firstNumeric >= 0 ? { col: firstNumeric, dir: "desc" } : { col: 0, dir: "asc" },
  );

  // Shared grid track list so header and body columns line up: text columns
  // flex, numeric columns take a compact auto-sized track.
  const gridTemplateColumns = columns
    .map((c) => (c.numeric ? "minmax(64px,auto)" : "minmax(0,1fr)"))
    .join(" ");

  function clickHeader(col: number) {
    setSort((s) =>
      s.col === col
        ? { col, dir: s.dir === "asc" ? "desc" : "asc" }
        : { col, dir: columns[col].numeric ? "desc" : "asc" },
    );
  }

  const sorted = [...rows].sort((a, b) => compareRows(a, b, columns, sort.col, sort.dir));

  return (
    <div style={{ marginTop: 6 }}>
      {table.title && (
        <div style={{ fontSize: 11, color: "var(--ui-text-secondary)", marginBottom: 3 }}>{table.title}</div>
      )}
      <div style={{ border: "1px solid var(--chrome-border)", borderRadius: 4, overflow: "hidden" }}>
        <div
          style={{
            display: "grid",
            gridTemplateColumns,
            background: "var(--chrome-bg-deep)",
            borderBottom: "1px solid var(--chrome-border)",
            fontSize: 11,
          }}
        >
          {columns.map((c, i) => {
            const active = sort.col === i;
            return (
              <div
                key={c.key}
                onClick={() => clickHeader(i)}
                style={{
                  padding: "4px 8px",
                  cursor: "pointer",
                  textAlign: c.numeric ? "right" : "left",
                  color: active ? "var(--ui-text-primary)" : "var(--ui-text-dim)",
                  fontWeight: active ? 600 : 400,
                  userSelect: "none",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                <Tooltip content={`sort by ${c.label}`}>
                  {c.label}
                  {active ? (sort.dir === "asc" ? " ▲" : " ▼") : ""}
                </Tooltip>
              </div>
            );
          })}
          {sorted.map((row, r) => (
            // Row spans the whole grid via display:contents so its cells join
            // the parent grid's columns.
            <div key={r} style={{ display: "contents" }}>
              {row.map((cell, ci) => (
                <span
                  key={columns[ci].key}
                  style={{
                    padding: "4px 8px",
                    fontSize: 12,
                    color: "var(--ui-text-muted)",
                    textAlign: columns[ci].numeric ? "right" : "left",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    borderTop: "1px solid var(--chrome-border)",
                  }}
                >
                  {cell.text}
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
});

// The numeric sort value of a cell, plus whether it is "bad" (missing) so it can
// be forced to the bottom regardless of direction.
function numValue(cell: ReportCell): { v: number; bad: boolean } {
  const n = cell.num;
  if (n == null || !Number.isFinite(n)) return { v: 0, bad: true };
  return { v: n, bad: false };
}

// Compare two rows for the active column. Numeric columns honor `dir` but always
// sink bad rows to the bottom and tie-break on column 0's text; text columns
// compare case-insensitively on the cell text.
function compareRows(
  a: ReportCell[],
  b: ReportCell[],
  columns: ReportColumn[],
  col: number,
  dir: "asc" | "desc",
): number {
  const tie = (a[0]?.text ?? "").localeCompare(b[0]?.text ?? "", undefined, { sensitivity: "base" });
  if (!columns[col].numeric) {
    const cmp = (a[col]?.text ?? "").localeCompare(b[col]?.text ?? "", undefined, { sensitivity: "base" });
    return dir === "asc" ? cmp || tie : -(cmp || tie);
  }
  const av = numValue(a[col]);
  const bv = numValue(b[col]);
  if (av.bad && bv.bad) return tie;
  if (av.bad) return 1;
  if (bv.bad) return -1;
  const cmp = av.v - bv.v;
  if (cmp !== 0) return dir === "asc" ? cmp : -cmp;
  return tie;
}
