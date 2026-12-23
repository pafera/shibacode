import type { CSSProperties } from "react";
import type { TooltipContentProps } from "recharts";
import { costText } from "../lib/costText";
import { zoomVh, zoomVw } from "../lib/viewportUnits";

// Recharts clones `content` with the whole chart config plus the three props
// read here; the rest is ignored, so they stay optional and the component can
// be rendered directly in a test.
type CostTooltipProps = Partial<
  Pick<TooltipContentProps<number, string>, "active" | "payload" | "label">
>;

// Two metric pairs, each a right-aligned number followed by its bar track. The
// number columns are sized for the longest value the backend emits at 11px
// monospace — "1,234,567" tokens, "$123.45" or "1.2M tokens" of cost.
const TOKENS_WIDTH = 78;
const COST_WIDTH = 92;
const TRACK_WIDTH = 72;

/** A series' cost in one bucket: whole cents, plus the backend's own label for
 *  it (see `lib/costText.ts`). Never re-derived here. */
export interface SeriesCost {
  cents: number;
  label: string;
}

/** Carried on every chart data row, keyed by the series' `dataKey` — the only
 *  thing a recharts payload entry and its cost have in common. */
export type SeriesCosts = Record<string, SeriesCost | undefined>;

/** Each series' token count in one bucket, keyed the same way. The charts plot
 *  cost, so the tokens are what rides on the row now. */
export type SeriesTokens = Record<string, number | undefined>;

interface MetricRow {
  name: string;
  /** The plotted series: cost in cents. */
  cost: SeriesCost | null;
  /** The metric the chart does not plot, carried on the row. */
  tokens: number | null;
  color: string;
}

function costOf(entry: { payload?: unknown; dataKey?: unknown }): SeriesCost | null {
  const row = entry.payload as { costs?: SeriesCosts } | undefined;
  if (typeof entry.dataKey !== "string") return null;
  return row?.costs?.[entry.dataKey] ?? null;
}

function tokensOf(entry: { payload?: unknown; dataKey?: unknown }): number | null {
  const row = entry.payload as { tokens?: SeriesTokens } | undefined;
  if (typeof entry.dataKey !== "string") return null;
  const tokens = row?.tokens?.[entry.dataKey];
  return typeof tokens === "number" ? tokens : null;
}

function toRows(payload: CostTooltipProps["payload"]): MetricRow[] {
  const rows: MetricRow[] = [];
  for (const entry of payload ?? []) {
    // The plotted value is the cost; a series recharts drew no number for is
    // not a row worth listing.
    if (typeof entry.value !== "number") continue;
    rows.push({
      name: String(entry.name ?? entry.dataKey ?? ""),
      cost: costOf(entry),
      tokens: tokensOf(entry),
      color: entry.color ?? "var(--ui-text-primary, #e6e6e6)",
    });
  }
  // Descending: the model that cost the most in this bucket is the one being
  // looked for.
  return rows.sort((a, b) => (b.cost?.cents ?? -1) - (a.cost?.cents ?? -1));
}

const NUMBER_CELL: CSSProperties = {
  fontVariantNumeric: "tabular-nums",
  overflow: "hidden",
  padding: "1px 8px",
  textAlign: "right",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};

const HEAD_CELL: CSSProperties = {
  color: "var(--ui-text-secondary, #a0a0a0)",
  fontWeight: 600,
  padding: "0 0 2px 0",
  // Opaque, like the panel: rows scroll under this row.
  background: "var(--chrome-bg-deep, #16161e)",
  position: "sticky",
  top: 0,
};

function MetricBar({ pct, color, testId }: { pct: number; color: string; testId: string }) {
  return (
    <div
      style={{
        background: "var(--chrome-border, #2f3342)",
        borderRadius: 2,
        height: 8,
        width: "100%",
      }}
    >
      <div
        data-testid={testId}
        style={{ background: color, borderRadius: 2, height: 8, width: `${pct}%` }}
      />
    </div>
  );
}

/**
 * Tooltip content for the CostPanel charts: an opaque panel holding a table of
 * the hovered bucket's models — one row per model, costliest first, with the
 * cost the chart plots and the tokens it does not, each carrying a bar sized
 * against that metric's largest value in the bucket.
 */
export function CostChartTooltip({ active, payload, label }: CostTooltipProps) {
  if (!active) return null;
  const rows = toRows(payload);
  if (rows.length === 0) return null;
  const maxTokens = Math.max(...rows.map((r) => r.tokens ?? 0), 1);
  const maxCents = Math.max(...rows.map((r) => r.cost?.cents ?? 0), 1);

  return (
    <div
      data-testid="cost-tooltip"
      style={{
        // Opaque, and with literal fallbacks: an unset `var()` drops the whole
        // declaration, and a see-through tooltip over a chart is unreadable.
        background: "var(--chrome-bg-deep, #16161e)",
        border: "1px solid var(--chrome-border, #2f3342)",
        borderRadius: 4,
        boxShadow: "0 4px 14px rgba(0, 0, 0, 0.45)",
        color: "var(--ui-text-primary, #e6e6e6)",
        display: "flex",
        flexDirection: "column",
        fontFamily: "var(--ui-mono)",
        fontSize: 11,
        opacity: 1,
        padding: "6px 8px",
        // Recharts flips the tooltip against the chart box but cannot shrink
        // it, so a long model list, or one long model name, would otherwise run
        // off the window. Capped here — rows scrolling under the sticky header
        // — and again to the chart's own width by the caller's `wrapperStyle`.
        maxHeight: `min(${zoomVh(0.5)}, 320px)`,
        maxWidth: `min(560px, ${zoomVw(0.9)})`,
      }}
    >
      <div
        style={{
          color: "var(--ui-text-secondary, #a0a0a0)",
          flex: "0 0 auto",
          fontWeight: 600,
          marginBottom: 4,
          overflowWrap: "anywhere",
        }}
      >
        {label}
      </div>
      <div style={{ minHeight: 0, overflowY: "auto" }}>
        <table style={{ borderCollapse: "collapse", tableLayout: "fixed", width: "100%" }}>
          <colgroup>
            <col />
            <col style={{ width: TOKENS_WIDTH }} />
            <col style={{ width: TRACK_WIDTH }} />
            <col style={{ width: COST_WIDTH }} />
            <col style={{ width: TRACK_WIDTH }} />
          </colgroup>
          <thead>
            <tr>
              <th style={{ ...HEAD_CELL, textAlign: "left" }}>Model</th>
              <th colSpan={2} style={{ ...HEAD_CELL, textAlign: "center" }}>
                Tokens
              </th>
              <th colSpan={2} style={{ ...HEAD_CELL, textAlign: "center" }}>
                Cost
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={`${row.name}-${i}`}>
                <td
                  style={{ color: row.color, padding: "1px 8px 1px 0", overflowWrap: "anywhere" }}
                >
                  {row.name}
                </td>
                <td
                  style={{
                    ...NUMBER_CELL,
                    color:
                      row.tokens != null && row.tokens > 0
                        ? "var(--ui-text-primary, #e6e6e6)"
                        : "var(--ui-text-dim, #6b6b6b)",
                  }}
                >
                  {row.tokens == null ? "—" : row.tokens.toLocaleString()}
                </td>
                <td style={{ padding: "1px 0" }}>
                  <MetricBar
                    pct={((row.tokens ?? 0) / maxTokens) * 100}
                    color={row.color}
                    testId="cost-tooltip-token-bar"
                  />
                </td>
                <td
                  style={{
                    ...NUMBER_CELL,
                    color:
                      row.cost != null && row.cost.cents > 0
                        ? "var(--ui-text-primary, #e6e6e6)"
                        : "var(--ui-text-dim, #6b6b6b)",
                  }}
                >
                  {row.cost == null ? "—" : costText(row.cost.cents, row.cost.label)}
                </td>
                <td style={{ padding: "1px 0" }}>
                  <MetricBar
                    pct={((row.cost?.cents ?? 0) / maxCents) * 100}
                    color={row.color}
                    testId="cost-tooltip-cost-bar"
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
