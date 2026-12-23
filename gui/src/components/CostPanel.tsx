import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { applyBudgetSettings, costSummary, deleteSessions, getBudgetSettings } from "../bridge/commands";
import { useDomainStore } from "../stores/domain";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { costText } from "../lib/costText";
import { fmtInvokeError } from "../lib/invokeError";
import type {
  BudgetSettingsDto,
  CostSummaryResponse,
  CostSummaryRow as WireCostSummaryRow,
  SessionCostGroup,
  SubagentCostRow,
} from "../types";
import { DialogButton } from "./DialogButton";
import { dialogBody, dialogPanel } from "./dialogChrome";
import { useEscapeClose } from "../hooks/useEscapeClose";
import { CostChartTooltip, type SeriesCosts, type SeriesTokens } from "./CostChartTooltip";
import {
  BarChart, Bar, LineChart, Line, XAxis, YAxis,
  CartesianGrid, Tooltip, ResponsiveContainer,
} from "recharts";

export type TimeRange = "session" | "daily" | "weekly" | "month" | "all-time";
export type RangeView = TimeRange | "limits";

// Last response per `range|sessionId`, shown instantly on reopen while a
// revalidating fetch runs (the backend returns its own cache if nothing changed).
const summaryCache = new Map<string, CostSummaryResponse>();
export const __clearCostSummaryCache = () => summaryCache.clear();

const RANGES: { value: TimeRange; label: string }[] = [
  { value: "session", label: "Session" },
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Weekly" },
  { value: "month", label: "Monthly" },
  { value: "all-time", label: "All-Time" },
];

const VIEWS: { value: RangeView; label: string }[] = [
  ...RANGES,
  { value: "limits", label: "Limits" },
];

function dateRangeLabel(range: TimeRange): string {
  switch (range) {
    case "all-time":
      return "All-Time";
    case "session": {
      // Scoped by session id, not by the calendar day it happens to be. The
      // rows are this project's sessions, each expandable to its own spend.
      return "Sessions";
    }
    case "daily":
      return "Last 30 Days";
    case "weekly":
      return "Last 12 Weeks";
    case "month": {
      // Calendar months — no rolling window.
      return "All Months";
    }
  }
}

// `WireCostSummaryRow` (types.ts) is exactly what cost_summary sends; the two
// extra fields here are derived client-side by `enrichRows` and optional, so
// a raw wire row (no cache_hit_pct/cost_per_100m_cents key at all) still
// satisfies this type — `data.rows` and `enrichRows(data.rows)` share one name.
interface CostSummaryRow extends WireCostSummaryRow {
  // Derived by `derivedCells`; each undefined (rendered "—") when there is
  // nothing to divide by — no prompt, no tokens, or no dollars.
  cache_hit_pct?: number;
  cost_per_100m_cents?: number;
}

type SortKey = keyof CostSummaryRow;

interface SortConfig {
  key: SortKey;
  dir: "asc" | "desc";
}

// Cost follows Model: it belongs beside the thing that incurred it, and a reader
// scanning providers and models wants the price in the same glance. The track
// order here and the header arrays below are one order written twice — reorder
// them together or every cell lands in its neighbour's column.
// The checkbox that selects a row's sessions for deletion leads every
// selectable range; ranges without a session or period to name (All-Time's
// per-route rows) get no column at all.
const CHECK_COLS = "36px ";
const BASE_COLS = "minmax(140px, 1fr) minmax(140px, 1fr) 110px 110px 110px 100px 100px";
const WITH_MONTH_COLS = "90px minmax(140px, 1fr) minmax(140px, 1fr) 110px 110px 110px 100px 100px";
// The Session range is a tree, so it leads with the session's own columns —
// when it started, the project it ran in, the prompt that began it — and then
// the (provider, model) columns its children break down into. A session has no
// single provider or model, so its two cells name the route its *first turn*
// ran on, which is the one route a session can be said to have started with;
// the children are where the full breakdown appears. The prompt used to share
// the Provider cell with them, which made the two compete for one track's width
// and left the prompt reading as a provider under the wrong header.
const SESSION_COLS =
  "110px minmax(80px, 120px) minmax(180px, 2fr) minmax(80px, 110px) minmax(140px, 1fr) 110px 110px 110px 100px 100px";

// Right-aligned numeric cell, shared by every row shape in the table.
//
// `muted`, not `dim`: dim is the theme's hint slot and lands near 3.4:1 on the
// surfaces this table draws on, under AA for text this size. These numbers are
// the content, not a hint.
const NUM_CELL = {
  padding: "5px 8px",
  textAlign: "right",
  color: "var(--ui-text-muted)",
} as const;

// The table's sticky header, painted above the rows that scroll under it.
const TABLE_HEADER_Z = 2;

// Recharts portals the tooltip into `.recharts-wrapper` — a node the table below
// is a later sibling of. Without a z-index of its own the panel is painted
// *under* that table's sticky header, which reads as a transparent background.
// `wrapperStyle` is the only handle on that wrapper; `maxWidth` caps the panel
// at the chart box recharts clamps against.
const CHART_TOOLTIP_WRAPPER = { maxWidth: "100%", zIndex: TABLE_HEADER_Z + 1 };

// The line chart plots the models its legend names, and the legend is a table
// with room for nine rows: recharts' own wrapping legend grew downward, and a
// Monthly range with a few dozen models spent the whole chart box on labels —
// leaving no plot to look at.
const TOP_MODELS = 9;
const LEGEND_COLS = "minmax(110px, 1fr) minmax(70px, 110px) 74px 80px";
const LEGEND_WIDTH = 420;
// The chart's own box, beside that table rather than above it, so neither the
// legend nor its rows come out of the plot's height.
const CHART_HEIGHT = 300;

const SORTABLE: Partial<Record<SortKey, string>> = {
  year_month: "Month",
  server_url: "Provider",
  model: "Model",
  prompt_tokens: "IN",
  completion_tokens: "OUT",
  cache_hit_pct: "Cache Hit %",
  cost_per_100m_cents: "Cost/100M",
  cost_cents: "Cost",
  cost_label: "Cost Label",
};

// The session tree's own columns: they label a row rather than order it, so they
// are not sort keys and have no entry in SORTABLE.
const STATIC_LABELS: Partial<Record<string, string>> = {
  started_at: "Start",
  project: "Project",
  prompt: "Prompt",
};

// A column's header text. The session tree's own labels come first, then the
// date column's (its wording depends on the range's granularity), then the
// sortable ones — the only group whose keys are `SortKey`s.
function columnLabel(key: string, dateHeader: string | null): string | undefined {
  if (key in STATIC_LABELS) return STATIC_LABELS[key];
  if (key === "year_month") return dateHeader ?? undefined;
  return SORTABLE[key as SortKey];
}

const MODEL_COLORS = [
  "#8884d8", "#82ca9d", "#ffc658", "#ff7300", "#a4de6c",
  "#d0ed57", "#ff6b6b", "#48c9b0", "#5dade2", "#af7ac5",
  "#f5b041", "#58d68d", "#e74c3c", "#3498db", "#2ecc71",
];

/** The charts plot cents; the y axis' ticks read as dollars. */
function costTick(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

function modelColor(key: string): string {
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = ((hash << 5) - hash + key.charCodeAt(i)) | 0;
  }
  return MODEL_COLORS[((hash % MODEL_COLORS.length) + MODEL_COLORS.length) % MODEL_COLORS.length];
}

/** The line chart's legend as a table: the models the chart plots, costliest
 *  first, each behind the swatch of its own line colour. */
function ChartLegendTable({ rows, hidden }: { rows: LegendRow[]; hidden: number }) {
  return (
    <div
      data-testid="chart-legend"
      style={{
        width: LEGEND_WIDTH,
        flex: "0 0 auto",
        height: CHART_HEIGHT,
        boxSizing: "border-box",
        border: "1px solid var(--chrome-border)",
        borderRadius: 6,
        background: "var(--chrome-bg-deep)",
        padding: "6px 8px",
        overflowY: "auto",
        fontSize: 10,
      }}
    >
      <div
        style={{
          display: "grid",
          gridTemplateColumns: LEGEND_COLS,
          gap: 6,
          paddingBottom: 3,
          borderBottom: "1px solid var(--chrome-border)",
          color: "var(--ui-text-secondary)",
          fontWeight: 600,
        }}
      >
        <span>Model</span>
        <span>Provider</span>
        <span style={{ textAlign: "right" }}>Cost</span>
        <span style={{ textAlign: "right" }}>Tokens</span>
      </div>
      {rows.map((r) => (
        <div
          key={r.key}
          data-testid="chart-legend-row"
          style={{
            display: "grid",
            gridTemplateColumns: LEGEND_COLS,
            gap: 6,
            padding: "3px 0",
            borderBottom: "1px solid var(--chrome-border)",
          }}
        >
          <span style={{ display: "flex", alignItems: "center", gap: 5, minWidth: 0 }}>
            <span
              style={{
                background: modelColor(r.key),
                borderRadius: 2,
                flex: "0 0 auto",
                height: 8,
                width: 8,
              }}
            />
            <span
              style={{
                color: "var(--ui-text-primary)",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
              title={r.key}
            >
              {r.model}
            </span>
          </span>
          <span
            style={{
              color: "var(--ui-text-muted)",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
            title={r.provider}
          >
            {r.provider}
          </span>
          {/* An unpriced route's backend label describes one bucket, not this
              series' total, so a series with no dollars gets a dash rather
              than a number nothing computed. */}
          <span
            style={{
              color: r.cents > 0 ? "var(--ui-text-primary)" : "var(--ui-text-muted)",
              textAlign: "right",
            }}
            title={r.cents > 0 ? undefined : "no dollar cost recorded for this route"}
          >
            {r.cents > 0 ? costText(r.cents, "") : "—"}
          </span>
          <span style={{ color: "var(--ui-text-muted)", textAlign: "right" }}>
            {r.tokens.toLocaleString()}
          </span>
        </div>
      ))}
      {hidden > 0 && (
        <div style={{ color: "var(--ui-text-muted)", paddingTop: 4 }}>
          +{hidden} more {hidden === 1 ? "model" : "models"} not plotted
        </div>
      )}
    </div>
  );
}

/** One chart data row: the plotted series — a cost in cents — plus the two
 *  metrics the tooltip reads it by, each keyed by that series' `dataKey` (see
 *  `CostChartTooltip`). */
export type ChartRow = Record<string, number | string | SeriesCosts | SeriesTokens>;

/** One row of the line chart's legend: a model the chart plots, and the totals
 *  the table lists it by. */
export interface LegendRow {
  key: string;
  provider: string;
  model: string;
  tokens: number;
  cents: number;
}

export type ChartData =
  | {
      type: "line";
      data: ChartRow[];
      keys: string[];
      legend: LegendRow[];
      /** Plotted series the legend has no room for; 0 when it names them all. */
      hidden: number;
    }
  | { type: "bar"; data: ChartRow[] };

export function buildChartData(rows: CostSummaryRow[], range: string): ChartData | null {
  if (range === "session" || !rows || rows.length === 0) return null;

  if (range === "all-time") {
    return {
      type: "bar",
      data: rows.map((r) => ({
        label: r.model,
        // One bar per model, so both maps are keyed by the Bar's own dataKey.
        cost: r.cost_cents,
        costs: { cost: { cents: r.cost_cents, label: r.cost_label } },
        tokens: { cost: r.prompt_tokens + r.completion_tokens },
      })),
    };
  }

  // A series plots its cost in cents; its tokens ride on the row beside it,
  // because a payload entry carries only what a series plots.
  const centsByDate = new Map<string, Record<string, number>>();
  const tokensByDate = new Map<string, Record<string, number>>();
  const costsByDate = new Map<string, SeriesCosts>();
  const totals = new Map<string, { tokens: number; cents: number }>();

  for (const row of rows) {
    if (!row.year_month) continue;
    const sk = `${row.server_url}|${row.model}`;
    const date = row.year_month;
    const tokens = row.prompt_tokens + row.completion_tokens;
    const cents = centsByDate.get(date) ?? {};
    cents[sk] = (cents[sk] ?? 0) + row.cost_cents;
    centsByDate.set(date, cents);
    const dayTokens = tokensByDate.get(date) ?? {};
    dayTokens[sk] = (dayTokens[sk] ?? 0) + tokens;
    tokensByDate.set(date, dayTokens);
    const costs = costsByDate.get(date) ?? {};
    costs[sk] = { cents: (costs[sk]?.cents ?? 0) + row.cost_cents, label: row.cost_label };
    costsByDate.set(date, costs);
    const total = totals.get(sk) ?? { tokens: 0, cents: 0 };
    total.tokens += tokens;
    total.cents += row.cost_cents;
    totals.set(sk, total);
  }

  const sortedDates = Array.from(centsByDate.keys()).sort();
  // Ranked by cost — the panel's question — with tokens breaking the ties, so
  // a route nobody prices still makes the cut when it is what the chart shows.
  const ranked = Array.from(totals.entries()).sort(
    (a, b) => b[1].cents - a[1].cents || b[1].tokens - a[1].tokens
  );
  const top = ranked.slice(0, TOP_MODELS);
  const keysArr = top.map(([k]) => k);

  return {
    type: "line",
    data: sortedDates.map((date) => {
      const dayCosts = costsByDate.get(date) ?? {};
      const dayTokens = tokensByDate.get(date) ?? {};
      return {
        dateLabel: date,
        // Only the plotted series: a payload naming a metric for a line the
        // chart does not draw is a row the tooltip can never be asked about.
        costs: Object.fromEntries(keysArr.map((k) => [k, dayCosts[k]])),
        tokens: Object.fromEntries(keysArr.map((k) => [k, dayTokens[k] ?? 0])),
        ...Object.fromEntries(keysArr.map((k) => [k, centsByDate.get(date)?.[k] ?? 0])),
      };
    }),
    keys: keysArr,
    legend: top.map(([key, t]) => ({
      key,
      provider: key.slice(0, key.indexOf("|")),
      model: key.slice(key.indexOf("|") + 1),
      tokens: t.tokens,
      cents: t.cents,
    })),
    hidden: ranked.length - top.length,
  };
}

function computeDateHeader(rows: CostSummaryRow[] | undefined): string | null {
  if (!rows || rows.length === 0) return null;
  const sample = rows.find((r) => r.year_month != null);
  if (!sample?.year_month) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(sample.year_month)) return "Date";
  if (/^\d{4}-W\d{2}$/.test(sample.year_month)) return "Week";
  if (/^\d{4}-\d{2}$/.test(sample.year_month)) return "Month";
  return "Date";
}

function sortRows(rows: CostSummaryRow[], sort: SortConfig | null): CostSummaryRow[] {
  if (sort == null) return rows;
  const { key, dir } = sort;
  const mult = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const va = a[key];
    const vb = b[key];
    if (typeof va === "number" && typeof vb === "number") {
      return (va - vb) * mult;
    }
    const sa = String(va ?? "");
    const sb = String(vb ?? "");
    return sa.localeCompare(sb) * mult;
  });
}

/** A row's blended price per 100M tokens: what a fixed unit of work costs on
 *  that route, whatever its prompt/completion/cache mix, so two models with
 *  different mixes compare on one number. This is the TUI's `Cost/100M`
 *  column (`per_100m` in `costs_picker`).
 *
 *  Undefined for a row with no tokens, and for one with no dollars: an
 *  unpriced route's label names the units it bills in rather than a price, so
 *  a `$0.00` beside the Cost cell's own units label would read as free. */
function per100m(cents: number, tokens: number): number | undefined {
  if (tokens === 0 || cents === 0) return undefined;
  return (cents * 1_000_000) / tokens;
}

// Derive the two sortable cells the wire does not carry: the prompt's cached
// share (0-100) and the blended price per 100M tokens.
function derivedCells(r: {
  prompt_tokens: number;
  completion_tokens: number;
  cached_prompt_tokens: number;
  cost_cents: number;
}) {
  const hit =
    r.prompt_tokens > 0
      ? Math.min(10000, Math.floor((r.cached_prompt_tokens / r.prompt_tokens) * 10000)) / 100
      : undefined;
  return {
    cache_hit_pct: hit,
    cost_per_100m_cents: per100m(r.cost_cents, r.prompt_tokens + r.completion_tokens),
  };
}

const fmtPct = (p: number) => `${p.toFixed(2)}%`;

/** The `Cost/100M` cell: dollars to the cent, as the TUI prints it. */
const fmtPer100m = (cents: number | undefined) =>
  cents != null ? `$${cents.toFixed(2)}` : "—";

function enrichRows(rows: CostSummaryRow[]): CostSummaryRow[] {
  return rows.map((r) => ({ ...r, ...derivedCells(r) }));
}

/** A session-tree row with the same derived fields `enrichRows` adds. */
type EnrichedSubagent = SubagentCostRow & {
  cache_hit_pct?: number;
  cost_per_100m_cents?: number;
};

/** A session row's start time, in the reader's own timezone.
 *
 *  The session file's timestamp is preferred; a session whose file is gone
 *  falls back to its first usage row's UTC timestamp, and a session with
 *  neither (no rows yet, no sidecar) shows a dash rather than a zero. */
function sessionStartLabel(g: { started_unix: number; started_at: string }): string {
  const p = (n: number) => String(n).padStart(2, "0");
  if (g.started_unix > 0) {
    const d = new Date(g.started_unix * 1000);
    return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(g.started_at);
  return m ? `${m[2]}-${m[3]} ${m[4]}:${m[5]}` : "—";
}

/** `YYYY-MM` for a local date. */
function monthKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/** First day of the month `offset` months before `d` (offset 0 is `d`'s month). */
function monthBefore(d: Date, offset: number): Date {
  return new Date(d.getFullYear(), d.getMonth() - offset, 1);
}

/** The month a session started in, matching the Start column: the sidecar's
 *  local timestamp when present, else the first usage row's UTC timestamp.
 *  A session with neither (the open one before its first turn) belongs to
 *  the month the panel opened in, so it never drops out of the tree. */
function sessionMonthKey(
  g: { started_unix: number; started_at: string },
  currentKey: string,
): string {
  if (g.started_unix > 0) return monthKey(new Date(g.started_unix * 1000));
  const m = /^(\d{4})-(\d{2})/.exec(g.started_at);
  return m ? `${m[1]}-${m[2]}` : currentKey;
}

const monthLabel = (d: Date) =>
  d.toLocaleString("en-US", { month: "long", year: "numeric" });

/** A session is off disk when the backend sent no `session_path` for it: the
 *  path is only set when its file exists. The current session is exempt — it
 *  is open here even before its file is first written. */
function isNoLongerOnDisk(g: { session_path: string; is_current: boolean }): boolean {
  return !g.session_path && !g.is_current;
}

/** What a session row is called: the first line of the prompt that began it,
 *  its id when there is no prompt to show — or, when the session file is gone
 *  (which is why there is no prompt), that it is no longer on disk. */
function sessionLabel(g: {
  session_id: string;
  session_path: string;
  is_current: boolean;
  initial_prompt: string | null;
}): string {
  const first = g.initial_prompt?.split("\n")[0]?.trim();
  if (!first) {
    if (isNoLongerOnDisk(g)) return "No longer on disk";
    return g.session_id || "(unnamed session)";
  }
  return first.length > 90 ? `${first.slice(0, 90)}…` : first;
}

/** One child row of the session tree: a session's own (provider, model) row,
 *  or one of its subagents'. `lead` is the subagent's `#id`, blank for the
 *  session's own rows. */
function SessionChildRow({
  cols,
  lead,
  provider,
  model,
  row,
}: {
  cols: string;
  lead: string;
  provider: string;
  model: string;
  row: {
    prompt_tokens: number;
    completion_tokens: number;
    cached_prompt_tokens: number;
    cost_cents: number;
    cost_label: string;
    cache_hit_pct?: number;
    cost_per_100m_cents?: number;
  };
}) {
  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: cols,
        fontSize: 11,
        borderBottom: "1px solid var(--chrome-border)",
      }}
    >
      {/* Checkbox, start, project and prompt are the session's own columns: a
          child row has none of them, and it belongs to the session drawn above
          it. */}
      <span />
      <span />
      <span />
      <span />
      <span
        style={{
          padding: "5px 8px",
          color: "var(--ui-text-secondary)",
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
        }}
        title={provider}
      >
        {lead !== "" && (
          <span style={{ color: "var(--ui-text-muted)", marginRight: 6 }}>{lead}</span>
        )}
        {provider}
      </span>
      <span
        style={{
          padding: "5px 8px",
          color: "var(--ui-text-primary)",
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
        }}
        title={model}
      >
        {model}
      </span>
      <span
        style={{
          ...NUM_CELL,
          color: row.cost_cents > 0 ? "var(--ui-text-primary)" : "var(--ui-text-muted)",
          fontWeight: row.cost_cents > 0 ? 700 : 400,
        }}
      >
        {costText(row.cost_cents, row.cost_label)}
      </span>
      <span style={NUM_CELL}>{row.prompt_tokens.toLocaleString()}</span>
      <span style={NUM_CELL}>{row.completion_tokens.toLocaleString()}</span>
      <span style={NUM_CELL}>
        {row.cache_hit_pct != null ? fmtPct(row.cache_hit_pct) : "—"}
      </span>
      <span style={NUM_CELL}>{fmtPer100m(row.cost_per_100m_cents)}</span>
    </div>
  );
}

const PAGER_BUTTON_STYLE: React.CSSProperties = {
  padding: "4px 10px",
  borderRadius: 4,
  fontSize: 11,
  fontFamily: "inherit",
  background: "var(--ui-control-surface)",
  color: "var(--ui-text-secondary)",
  border: "1px solid var(--chrome-border)",
};

const LIMIT_INPUT_STYLE = {
  background: "var(--chrome-bg-deep)",
  border: "1px solid var(--chrome-border)",
  borderRadius: 6,
  color: "var(--ui-text-primary)",
  fontFamily: "var(--ui-mono)",
  fontSize: 12,
  padding: "5px 8px",
};

export function CostPanel({
  serverUrl,
  model,
  cwd,
  sessionId,
  onClose,
  initialView = "session",
}: {
  serverUrl: string;
  model: string;
  cwd: string;
  sessionId: string | null;
  onClose: () => void;
  // The range the panel opens on, for the status-bar pills that lead here: the
  // session cost pill must land on Session, the monthly one on Monthly.
  initialView?: RangeView;
}) {
  const containerRef = useFocusTrap(true);
  const [view, setView] = useState<RangeView>(initialView);
  // Limits fetches no range, so it has nothing to seed from — Session is the
  // range the panel already leads with.
  const [range, setRange] = useState<TimeRange>(
    initialView === "limits" ? "session" : initialView
  );
  const [data, setData] = useState<CostSummaryResponse | null>(() => {
    const monthArg = initialView === "session" ? monthKey(new Date()) : "";
    return summaryCache.get(`${range}|${sessionId ?? ""}|${monthArg}`) ?? null;
  });
  const [loading, setLoading] = useState(false);
  // Set while a refetch runs over rows already on screen, so the table can stay
  // put and only a quiet "refreshing…" says a newer answer is on its way.
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sort, setSort] = useState<SortConfig | null>(null);
  const [budget, setBudget] = useState<BudgetSettingsDto | null>(null);
  const [dailyTokens, setDailyTokens] = useState("");
  const [dailyCents, setDailyCents] = useState("");
  const [monthlyCents, setMonthlyCents] = useState("");
  const [applying, setApplying] = useState(false);
  const [applyMessage, setApplyMessage] = useState<string | null>(null);
  const [applyLevel, setApplyLevel] = useState<string | null>(null);
  // Which session rows of the Session range's tree are open.
  const [expandedSessions, setExpandedSessions] = useState<Set<string>>(new Set());
  // The Session range lists one month at a time: 0 is the month the panel
  // opened in, 1 the month before it, and so on. The bottom toolbar pages
  // back through earlier months.
  const [monthOffset, setMonthOffset] = useState(0);
  const [currentMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const viewedMonth = useMemo(
    () => monthBefore(currentMonth, monthOffset),
    [currentMonth, monthOffset],
  );
  const viewedMonthKey = monthKey(viewedMonth);
  // The key of the response the table is currently showing: matching key means
  // a refetch is a refresh of what is on screen, not a new table.
  const shownKeyRef = useRef<string | null>(null);
  const prefetchedRef = useRef<Set<string>>(new Set());
  // Session files checked for deletion: one per session row in the Session
  // range, every file a period's total row names in the Daily/Weekly/Monthly
  // ranges. Keyed by path because that is what `deleteSessions` takes.
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deletingSessions, setDeletingSessions] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  // The last checkbox clicked, which a shift-click extends the range from.
  const lastSelectedRef = useRef<{ kind: "session"; key: string } | { kind: "period"; key: string } | null>(null);

  function toggleSession(id: string) {
    setExpandedSessions((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  // The Session range's tree for the viewed month, with the derived cache
  // percentages each row shows. Null for every other range, which is a flat
  // table.
  const sessionTree = useMemo(() => {
    if (range !== "session" || data == null) return null;
    const currentKey = monthKey(currentMonth);
    return (data.sessions ?? [])
      .filter((g) => sessionMonthKey(g, currentKey) === viewedMonthKey)
      .map((g: SessionCostGroup) => ({
      ...g,
      // A session's price is its total, which covers its own rows and its
      // subagents' — what the session cost.
      ...derivedCells({
        prompt_tokens: g.prompt_tokens,
        completion_tokens: g.completion_tokens,
        cached_prompt_tokens: g.cached_prompt_tokens,
        cost_cents: g.total_cost_cents,
      }),
      rows: enrichRows(g.rows),
      subagents: g.subagents.map(
        (s): EnrichedSubagent => ({ ...s, ...derivedCells(s) })
      ),
    }));
  }, [range, data, currentMonth, viewedMonthKey]);

  // Whether any session exists in a month older than the one on screen, which
  // is what the Previous button pages toward. The backend answers it in SQL
  // over the same month window, so the panel does not need the other months'
  // sessions to know they exist.
  const hasOlderSessions = data?.has_older === true;

  // Both detail and pinned total rows need the derived cache fields.
  const enrichedRows = useMemo(
    () => (data ? enrichRows(data.rows) : null),
    [data]
  );

  const sortedRows = enrichedRows
    ? sortRows(enrichedRows.filter((r) => r.server_url !== ""), sort)
    : null;

  // Map year_month → total row (rows with empty server_url emitted by the backend).
  const totalRowsByMonth = useMemo(() => {
    if (!enrichedRows) return new Map<string, CostSummaryRow>();
    const m = new Map<string, CostSummaryRow>();
    for (const r of enrichedRows) {
      if (r.server_url === "" && r.year_month) {
        m.set(r.year_month, r);
      }
    }
    return m;
  }, [enrichedRows]);

  // Each group of detail rows followed by its period's total row; sort applies only to detail rows.
  const displayRows = useMemo(() => {
    if (!sortedRows || sortedRows.length === 0) return null;
    const items: { row: CostSummaryRow; isTotal: boolean }[] = [];
    let prevYm: string | null = null;
    for (const row of sortedRows) {
      const ym = row.year_month ?? null;
      if (prevYm !== null && ym !== prevYm) {
        const total = totalRowsByMonth.get(prevYm);
        if (total) items.push({ row: total, isTotal: true });
      }
      items.push({ row, isTotal: false });
      prevYm = ym;
    }
    if (prevYm) {
      const total = totalRowsByMonth.get(prevYm);
      if (total) items.push({ row: total, isTotal: true });
    }
    return items;
  }, [sortedRows, totalRowsByMonth]);
  const dateHeader = computeDateHeader(data?.rows);
  const showSelectCol = range !== "all-time";
  const tableCols =
    `${showSelectCol ? CHECK_COLS : ""}` +
    (sessionTree != null ? SESSION_COLS : dateHeader != null ? WITH_MONTH_COLS : BASE_COLS);

  // The rows a checkbox can select, in the order they are drawn: sessions
  // still on disk (the open one is locked by its own tab, so it is excluded),
  // and each period's total row with the session files behind its spend.
  const sessionSelectPaths = (sessionTree ?? [])
    .filter((g) => g.session_path && !g.is_current)
    .map((g) => g.session_path);
  const periodTotals = (displayRows ?? [])
    .filter((item) => item.isTotal)
    .map((item) => ({ label: item.row.year_month ?? "", paths: item.row.session_paths ?? [] }))
    .filter((t) => t.paths.length > 0);
  const allRowPaths =
    range === "session" ? sessionSelectPaths : periodTotals.flatMap((t) => t.paths);

  function toggleSessionSelection(path: string, extend: boolean) {
    if (!path) return;
    const keys = sessionSelectPaths;
    const at = keys.indexOf(path);
    if (at < 0) return;
    const last = lastSelectedRef.current;
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      if (extend && last?.kind === "session") {
        const from = keys.indexOf(last.key);
        if (from >= 0) {
          for (let i = Math.min(from, at); i <= Math.max(from, at); i++) next.add(keys[i]);
          return next;
        }
      }
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
    lastSelectedRef.current = { kind: "session", key: path };
  }

  function togglePeriodSelection(label: string, extend: boolean) {
    const at = periodTotals.findIndex((t) => t.label === label);
    if (at < 0) return;
    const target = periodTotals[at];
    const last = lastSelectedRef.current;
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      if (extend && last?.kind === "period") {
        const from = periodTotals.findIndex((t) => t.label === last.key);
        if (from >= 0) {
          for (let i = Math.min(from, at); i <= Math.max(from, at); i++) {
            for (const p of periodTotals[i].paths) next.add(p);
          }
          return next;
        }
      }
      const allSelected = target.paths.every((p) => next.has(p));
      for (const p of target.paths) {
        if (allSelected) next.delete(p);
        else next.add(p);
      }
      return next;
    });
    lastSelectedRef.current = { kind: "period", key: label };
  }

  function clearSelection() {
    setSelectedPaths(new Set());
    lastSelectedRef.current = null;
    setConfirmingDelete(false);
  }

  function renderSelectCell({
    checked,
    disabled,
    ariaLabel,
    title,
    onToggle,
  }: {
    checked: boolean;
    disabled: boolean;
    ariaLabel: string;
    // Why the box cannot be ticked, shown on hover: the current session is
    // locked by its tab, and a session whose file is gone has nothing to
    // delete. Without it a disabled box just looks like a dead click.
    title?: string;
    onToggle: (extend: boolean) => void;
  }) {
    // A <label> around the box: the whole cell — not just the ~14px box —
    // forwards the click to the input, which is what makes the row-sized
    // target users actually aim at work. The input's own onClick still owns
    // the toggle (it carries shiftKey); the row handler below ignores clicks
    // that came through this cell so a tick is never applied twice.
    return (
      <label
        title={disabled ? title : undefined}
        style={{
          padding: "8px 10px",
          display: "flex",
          alignItems: "center",
          cursor: disabled ? "not-allowed" : "pointer",
          opacity: disabled ? 0.45 : 1,
        }}
      >
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onClick={(e) => {
            e.stopPropagation();
            onToggle(e.shiftKey);
          }}
          onChange={() => {}}
          aria-label={ariaLabel}
          style={{ width: 15, height: 15, margin: 0, cursor: disabled ? "not-allowed" : "pointer" }}
        />
      </label>
    );
  }

  // Clicking a selectable row toggles its selection too: the checkbox cell is
  // 28px wide, so most aimed clicks land on the row. The expander (and any
  // other interactive child) keeps its own click — this only fills the rest.
  function rowSelectionClick(
    e: React.MouseEvent,
    selectable: boolean,
    onToggle: (extend: boolean) => void,
  ) {
    if (!selectable) return;
    const t = e.target as HTMLElement;
    if (t.closest('[data-expander], input, button, a, label')) return;
    onToggle(e.shiftKey);
  }

  async function deleteSelectedSessions() {
    setConfirmingDelete(false);
    setDeletingSessions(true);
    setDeleteError(null);
    try {
      const errors = await deleteSessions(Array.from(selectedPaths));
      // Refetch either way: what was deleted leaves the table, and what was
      // refused (the open session, a vanished file) stays listed to re-pick.
      // Every cached page may name the deleted files, so all of them go.
      summaryCache.clear();
      shownKeyRef.current = null;
      setSelectedPaths(new Set());
      lastSelectedRef.current = null;
      setReloadNonce((n) => n + 1);
      if (errors.length > 0) setDeleteError(errors.join("\n"));
      const domain = useDomainStore.getState();
      domain.loadProjects().catch(console.error);
      for (const cwd of Object.keys(useDomainStore.getState().sessionsByCwd)) {
        domain.loadSessions(cwd).catch(console.error);
      }
    } catch (e) {
      setDeleteError(fmtInvokeError(e));
    } finally {
      setDeletingSessions(false);
    }
  }
  // Exclude backend-inserted summary rows (empty server_url) from the chart data.
  const chartDetailRows = useMemo(() => (data?.rows ?? []).filter((r) => r.server_url !== ""), [data]);
  const chartData = useMemo(() => buildChartData(chartDetailRows, range), [chartDetailRows, range]);

  // Bound here rather than read as `data?.collapse` at the use site so
  // the null check and the field reads are the same narrowed reference.
  const collapse = data?.collapse ?? null;

  // The Session range shows one month's tree, so the header's total and cache
  // figures describe that month rather than every session on the ledger.
  const totalCostCents = useMemo(() => {
    if (range !== "session" || !data) return data?.total_cost_cents ?? 0;
    return (sessionTree ?? []).reduce((n, g) => n + g.total_cost_cents, 0);
  }, [range, data, sessionTree]);

  // null when no prompt tokens to divide by; the summary line omits the cache segment.
  const cacheSummary = useMemo(() => {
    if (!data) return null;
    let prompt = 0;
    let cached = 0;
    if (range === "session") {
      for (const g of sessionTree ?? []) {
        prompt += g.prompt_tokens;
        cached += g.cached_prompt_tokens;
      }
    } else {
      for (const r of data.rows) {
        if (r.server_url === "") continue;
        prompt += r.prompt_tokens;
        cached += r.cached_prompt_tokens;
      }
    }
    if (prompt === 0) return null;
    const hit = Math.min(10000, Math.floor((cached / prompt) * 10000));
    return { hit: hit / 100, miss: (10000 - hit) / 100 };
  }, [data, range, sessionTree]);

  function toggleSort(key: SortKey) {
    setSort((prev) => {
      if (prev && prev.key === key) {
        // Flip direction, or clear if already descending
        if (prev.dir === "asc") return { key, dir: "desc" };
        return null;
      }
      return { key, dir: "asc" };
    });
  }

  // Limits view fetches nothing. The Session range asks for the one month the
  // toolbar is on; the backend scopes the query in SQL, so the panel never sees
  // another month's sessions.
  useEffect(() => {
    if (view === "limits") return;
    const monthArg = range === "session" ? viewedMonthKey : "";
    const key = `${range}|${sessionId ?? ""}|${monthArg}`;
    const cached = summaryCache.get(key);
    let live = true;
    if (cached) setData(cached);
    const sameKey = shownKeyRef.current === key;
    setLoading(!cached && !sameKey);
    setRefreshing(Boolean(cached) || sameKey);
    setError(null);
    costSummary(range, sessionId ?? "", monthArg, reloadNonce > 0)
      .then((result) => {
        summaryCache.set(key, result);
        if (live) {
          shownKeyRef.current = key;
          setData(result);
        }
      })
      .catch((e) => live && setError(fmtInvokeError(e)))
      .finally(() => {
        if (live) {
          setLoading(false);
          setRefreshing(false);
        }
      });
    return () => {
      live = false;
    };
  }, [range, view, sessionId, viewedMonthKey, reloadNonce]);

  // After the first paint, warm the other tabs' caches in the background: a
  // tab switch then has rows to show at once, while still revalidating. The
  // Session range is prefetched only for the month the toolbar is on.
  useEffect(() => {
    if (view === "limits") return;
    const handle = setTimeout(() => {
      for (const r of RANGES) {
        if (r.value === range) continue;
        const monthArg = r.value === "session" ? viewedMonthKey : "";
        const key = `${r.value}|${sessionId ?? ""}|${monthArg}`;
        if (prefetchedRef.current.has(key)) continue;
        prefetchedRef.current.add(key);
        costSummary(r.value, sessionId ?? "", monthArg, false)
          .then((result) => summaryCache.set(key, result))
          .catch(() => {});
      }
    }, 0);
    return () => clearTimeout(handle);
  }, [range, view, sessionId, viewedMonthKey]);

  const loadBudget = useCallback(() => {
    setLoadError(null);
    getBudgetSettings(cwd)
      .then((dto) => {
        setBudget(dto);
        setDailyTokens(dto.daily_tokens?.toString() ?? "");
        setDailyCents(dto.daily_cents != null ? (dto.daily_cents / 100).toFixed(2) : "");
        setMonthlyCents(dto.monthly_cents != null ? (dto.monthly_cents / 100).toFixed(2) : "");
      })
      .catch((e) => {
        // Keep separate from applyMessage: routing a load failure through it would
        // show the editable form with empty inputs, and Apply would clear every cap.
        setLoadError(fmtInvokeError(e));
      });
  }, [cwd]);

  useEffect(() => {
    if (view === "limits") loadBudget();
  }, [view, loadBudget]);

  // No Enter handler: `data-autofocus` focuses Close, browser activates it on Enter.
  useEscapeClose(true, onClose);

  async function applyBudget() {
    setApplying(true);
    setApplyMessage(null);
    setApplyLevel(null);
    try {
      const outcome = await applyBudgetSettings(sessionId ?? "", cwd, dailyTokens, dailyCents, monthlyCents);
      setApplyLevel(outcome.level);
      setApplyMessage(
        outcome.text ?? (outcome.level === "info" ? "Applies on next message." : "Applied.")
      );
      loadBudget(); // refresh prefill to canonical saved values
    } catch (e) {
      setApplyLevel("error");
      setApplyMessage(fmtInvokeError(e));
    } finally {
      setApplying(false);
    }
  }

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-label="Cost & limits"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1000,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "rgba(0, 0, 0, 0.6)",
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        style={{
          ...dialogPanel("85%", "95%"),
          width: "95%",
          background: "var(--chrome-bg-surface)",
          border: "1px solid var(--chrome-border)",
          borderRadius: 8,
          padding: 16,
          fontFamily: "var(--ui-mono)",
          color: "var(--ui-text-primary)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            flexShrink: 0,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 10,
          }}
        >
          <span style={{ fontSize: 14, fontWeight: 600 }}>Cost Breakdown</span>
          <DialogButton
            autoFocus
            onClick={onClose}
            bg="var(--ui-control-surface)"
            style={{ padding: "4px 10px", fontWeight: 600 }}
          >
            ✕
          </DialogButton>
        </div>

        <div
          style={{
            flexShrink: 0,
            display: "flex",
            gap: 4,
            marginBottom: 10,
          }}
        >
          {VIEWS.map((r) => (
            <button
              key={r.value}
              onClick={() => {
                setView(r.value);
                if (r.value !== "limits") setRange(r.value);
                setMonthOffset(0);
                clearSelection();
                setDeleteError(null);
              }}
              style={{
                background:
                  view === r.value
                    ? "var(--ui-accent-primary)"
                    : "var(--chrome-border)",
                color: "var(--ui-text-primary)",
                border: "none",
                borderRadius: 6,
                padding: "4px 12px",
                cursor: "pointer",
                fontFamily: "var(--ui-mono)",
                fontSize: 11,
                fontWeight: view === r.value ? 700 : 500,
              }}
            >
              {r.label}
            </button>
          ))}
        </div>

        <div
          style={{
            flexShrink: 0,
            fontSize: 11,
            color: "var(--ui-text-muted)",
            marginBottom: 8,
          }}
        >
          Server: {serverUrl} &nbsp;|&nbsp; Model: {model}
          {view !== "limits" && (
            <>
              {" "}
              &nbsp;|&nbsp; Range: {dateRangeLabel(range)}
            </>
          )}
          {view !== "limits" && refreshing && (
            <>
              {" "}
              &nbsp;|&nbsp; <span data-testid="cost-refreshing">refreshing…</span>
            </>
          )}
          {view !== "limits" && data != null && (
            <>
              {" "}
              &nbsp;|&nbsp; Total:{" "}
              <strong>${(totalCostCents / 100).toFixed(2)}</strong>
            </>
          )}
          {view !== "limits" && cacheSummary != null && (
            <>
              {" "}
              &nbsp;|&nbsp; Cache:{" "}
              <strong>
                {fmtPct(cacheSummary.hit)} hit / {fmtPct(cacheSummary.miss)} miss
              </strong>
            </>
          )}
        </div>

        {/*
          Provider cache collapses — a prefix the provider had cached
          coming back as a miss on a request this client never moved, measured
          at 42-48% of all cache-miss tokens. Every figure and the sentence come
          from `cost_summary`, which reads them off core's `CollapseReport`; the
          same values `/cost` prints. Nothing here is recomputed, deliberately.
        */}
        {view !== "limits" && collapse != null && (
          <div
            style={{
              flexShrink: 0,
              fontSize: 11,
              lineHeight: 1.5,
              color: "var(--ui-text-muted)",
              border: "1px solid var(--chrome-border)",
              borderRadius: 6,
              padding: "6px 8px",
              marginBottom: 8,
              background: "var(--chrome-bg-deep)",
            }}
          >
            <strong style={{ color: "var(--ui-text-primary)" }}>
              Provider cache collapses: {collapse.episodes}
              {collapse.round_trips > 0
                ? ` of ${collapse.round_trips} round trips`
                : ""}
              , {collapse.tokens.toLocaleString()} prompt tokens re-billed
              {collapse.miss_share_pct != null
                ? ` (${collapse.miss_share_pct.toFixed(0)}% of this session's cache-miss tokens)`
                : ""}
            </strong>
            <div>{collapse.line}</div>
          </div>
        )}

        {view !== "limits" && chartData != null && (
          <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
            <div
              style={{
                flex: 1,
                minWidth: 0,
                height: CHART_HEIGHT,
                border: "1px solid var(--chrome-border)",
                borderRadius: 6,
                padding: "8px 4px",
                background: "var(--chrome-bg-deep)",
              }}
            >
              {chartData.type === "line" ? (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData.data}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--chrome-border)" />
                    <XAxis
                      dataKey="dateLabel"
                      tick={{ fontSize: 10, fill: "var(--ui-text-muted)" }}
                      interval="preserveStartEnd"
                    />
                    <YAxis
                      tick={{ fontSize: 10, fill: "var(--ui-text-muted)" }}
                      tickFormatter={costTick}
                    />
                    <Tooltip
                      content={<CostChartTooltip />}
                      wrapperStyle={CHART_TOOLTIP_WRAPPER}
                    />
                    {chartData.keys.map((k) => (
                      <Line
                        key={k}
                        type="monotone"
                        dataKey={k}
                        stroke={modelColor(k)}
                        strokeWidth={1.5}
                        dot={false}
                        name={k}
                      />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData.data}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--chrome-border)" />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 10, fill: "var(--ui-text-muted)" }}
                      interval={0}
                      angle={-20}
                      textAnchor="end"
                      height={40}
                    />
                    <YAxis
                      tick={{ fontSize: 10, fill: "var(--ui-text-muted)" }}
                      tickFormatter={costTick}
                    />
                    <Tooltip
                      content={<CostChartTooltip />}
                      wrapperStyle={CHART_TOOLTIP_WRAPPER}
                    />
                    <Bar dataKey="cost" fill="#8884d8" name="Total Cost" />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
            {chartData.type === "line" && (
              <ChartLegendTable rows={chartData.legend} hidden={chartData.hidden} />
            )}
          </div>
        )}

        {view === "limits" ? (
          <div
            style={{
              ...dialogBody({
                border: "1px solid var(--chrome-border)",
                borderRadius: 6,
                padding: "10px 12px",
                display: "flex",
                flexDirection: "column",
                gap: 10,
                fontSize: 11,
              }),
            }}
          >
            {loadError != null && budget == null ? (
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                  minHeight: 120,
                  fontSize: 12,
                  color: "var(--ui-status-error)",
                }}
              >
                <span>
                  Couldn&apos;t load current budget limits: {loadError}
                </span>
                <DialogButton
                  onClick={loadBudget}
                  bg="var(--ui-control-surface)"
                  style={{ padding: "4px 12px" }}
                >
                  Retry
                </DialogButton>
              </div>
            ) : budget == null ? (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  minHeight: 120,
                  fontSize: 12,
                  color: "var(--ui-text-muted)",
                }}
              >
                Loading…
              </div>
            ) : (
              <>
                {loadError != null && (
                  <div
                    style={{
                      color: "var(--ui-status-error)",
                      fontSize: 10,
                      lineHeight: 1.4,
                    }}
                  >
                    Couldn&apos;t refresh saved values: {loadError}
                  </div>
                )}
                <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                  <label style={{ fontWeight: 600 }}>Daily token limit</label>
                  <input
                    value={dailyTokens}
                    onChange={(e) => setDailyTokens(e.target.value)}
                    style={LIMIT_INPUT_STYLE}
                    placeholder="e.g. 500000, 500k, 2M"
                    spellCheck={false}
                  />
                  <div style={{ color: "var(--ui-text-muted)", fontSize: 10, lineHeight: 1.4 }}>
                    Caps total tokens per calendar day; works for every provider including
                    local/unit-billed ones. Accepts plain numbers and k/M shorthand (e.g.
                    500k, 2M). Default: no limit.
                  </div>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                  <label style={{ fontWeight: 600 }}>Daily spend limit</label>
                  <input
                    value={dailyCents}
                    onChange={(e) => setDailyCents(e.target.value)}
                    style={LIMIT_INPUT_STYLE}
                    placeholder="e.g. 2.50 or $2.50"
                    spellCheck={false}
                  />
                  <div style={{ color: "var(--ui-text-muted)", fontSize: 10, lineHeight: 1.4 }}>
                    Caps spend in dollars per calendar day (whole cents stored). Accepts a $
                    prefix and decimals (e.g. $2.50); fires only for providers with known
                    pricing. Default: no limit.
                  </div>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                  <label style={{ fontWeight: 600 }}>Monthly spend limit</label>
                  <input
                    value={monthlyCents}
                    onChange={(e) => setMonthlyCents(e.target.value)}
                    style={LIMIT_INPUT_STYLE}
                    placeholder="e.g. 100 or $100"
                    spellCheck={false}
                  />
                  <div style={{ color: "var(--ui-text-muted)", fontSize: 10, lineHeight: 1.4 }}>
                    Caps spend in dollars per calendar month; same input conventions (dollars
                    with optional $ prefix). Default: no limit.
                  </div>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 2 }}>
                  <DialogButton
                    onClick={applyBudget}
                    disabled={applying}
                    bg="var(--ui-accent-primary)"
                    style={{ padding: "5px 14px", opacity: applying ? 0.6 : 1 }}
                  >
                    Apply
                  </DialogButton>
                  {applying && (
                    <span style={{ color: "var(--ui-text-muted)", fontSize: 11 }}>
                      Applying…
                    </span>
                  )}
                </div>

                {applyMessage != null && (
                  <div
                    style={{
                      fontSize: 11,
                      color:
                        applyLevel === "error"
                          ? "var(--ui-status-error)"
                          : applyLevel === "info"
                            ? "var(--ui-text-muted)"
                            : "var(--ui-text-primary)",
                      whiteSpace: "pre-wrap",
                    }}
                  >
                    {applyMessage}
                  </div>
                )}
              </>
            )}
          </div>
        ) : (
        <div
          style={{
            ...dialogBody({ border: "1px solid var(--chrome-border)", borderRadius: 6 }),
          }}
        >
          <div
            style={{
              position: "sticky",
              top: 0,
              zIndex: TABLE_HEADER_Z,
              display: "grid",
              gridTemplateColumns: tableCols,
              background: "var(--chrome-bg-deep)",
              borderBottom: "1px solid var(--chrome-border)",
              fontSize: 11,
              fontWeight: 600,
            }}
          >
            {showSelectCol && <span style={{ padding: "6px 8px" }} />}
            {(sessionTree != null
              ? (["started_at", "project", "prompt", "server_url", "model", "cost_cents", "prompt_tokens", "completion_tokens", "cache_hit_pct", "cost_per_100m_cents"] as const)
              : dateHeader != null
              ? (["year_month", "server_url", "model", "cost_cents", "prompt_tokens", "completion_tokens", "cache_hit_pct", "cost_per_100m_cents"] as const)
              : (["server_url", "model", "cost_cents", "prompt_tokens", "completion_tokens", "cache_hit_pct", "cost_per_100m_cents"] as const)
            ).map((key) => {
              const sortable = !(key in STATIC_LABELS);
              const active = sortable && sort?.key === key;
              const arrow =
                active ? (sort!.dir === "asc" ? " ▲" : " ▼") : "";
              return (
                <span
                  key={key}
                  onClick={() => {
                    if (sortable) toggleSort(key as SortKey);
                  }}
                  style={{
                    padding: "6px 8px",
                    color: active
                      ? "var(--ui-text-primary)"
                      : "var(--ui-text-secondary)",
                    textAlign: key === "prompt_tokens" || key === "completion_tokens" || key === "cache_hit_pct" || key === "cost_per_100m_cents" || key === "cost_cents" ? "right" : "left",
                    cursor: sortable ? "pointer" : "default",
                    userSelect: "none",
                  }}
                >
                  {columnLabel(key, dateHeader)}{arrow}
                </span>
              );
            })}
          </div>

          {loading ? (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                minHeight: 120,
                fontSize: 12,
                color: "var(--ui-text-muted)",
              }}
            >
              Loading…
            </div>
          ) : error ? (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                minHeight: 120,
                fontSize: 12,
                color: "var(--ui-status-error)",
              }}
            >
              {error}
            </div>
          ) : data == null ||
            (sessionTree != null ? sessionTree.length === 0 : data.rows.length === 0) ? (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                minHeight: 120,
                fontSize: 12,
                color: "var(--ui-text-muted)",
              }}
            >
              {sessionTree != null
                ? `No sessions in ${monthLabel(viewedMonth)}.`
                : "No cost data available for this range."}
            </div>
          ) : sessionTree != null ? (
            sessionTree.map((g) => {
              const open = expandedSessions.has(g.session_id);
              const selectable = Boolean(g.session_path) && !g.is_current;
              return (
                <Fragment key={g.session_id}>
                  <div
                    onClick={(e) =>
                      rowSelectionClick(e, selectable, (extend) =>
                        toggleSessionSelection(g.session_path, extend),
                      )
                    }
                    style={{
                      display: "grid",
                      gridTemplateColumns: tableCols,
                      fontSize: 11,
                      cursor: selectable ? "pointer" : undefined,
                      borderBottom: "1px solid var(--chrome-border)",
                      background: g.is_current ? "var(--chrome-bg-deep)" : "transparent",
                    }}
                  >
                    {renderSelectCell({
                      checked: selectable && selectedPaths.has(g.session_path),
                      disabled: !selectable,
                      ariaLabel: `Select session ${g.session_id}`,
                      title: g.is_current
                        ? "This session is open — close its tab to delete it"
                        : "This session's file is no longer on disk",
                      onToggle: (extend) => toggleSessionSelection(g.session_path, extend),
                    })}
                    <span style={{ padding: "5px 8px", color: "var(--ui-text-muted)", fontSize: 10 }}>
                      {sessionStartLabel(g)}
                    </span>
                    {/* Always rendered, blank project or not: a row with one
                        cell fewer would shift every cell after it into the
                        wrong column. */}
                    <span
                      style={{
                        padding: "5px 8px",
                        color: "var(--ui-text-muted)",
                        fontSize: 10,
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                      title={g.cwd || undefined}
                    >
                      {g.project}
                    </span>
                    <span
                      style={{
                        padding: "5px 8px",
                        display: "flex",
                        alignItems: "baseline",
                        gap: 6,
                        minWidth: 0,
                      }}
                    >
                      {/* Its own click target: expanding a session to read its
                          prompt and subagents must not need a second gesture. */}
                      <span
                        data-expander=""
                        role="button"
                        tabIndex={0}
                        aria-expanded={open}
                        aria-label={`${open ? "collapse" : "expand"} ${g.session_id}`}
                        onClick={() => toggleSession(g.session_id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            toggleSession(g.session_id);
                          }
                        }}
                        style={{
                          cursor: "pointer",
                          color: "var(--ui-text-secondary)",
                          flex: "0 0 auto",
                        }}
                      >
                        {open ? "▾" : "▸"}
                      </span>
                      {/* The prompt is the row's label, and it ellipsizes
                          inside its own column, so the expander and the badge
                          beside it keep their width: a flex item will not
                          shrink below its content unless `min-width: 0` says it
                          may, and the label is the one that should yield. */}
                      <span
                        style={{
                          color: "var(--ui-text-primary)",
                          flex: "0 1 auto",
                          minWidth: 0,
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                        title={
                          g.initial_prompt?.trim()
                            ? g.initial_prompt
                            : isNoLongerOnDisk(g)
                              ? "No longer on disk"
                              : undefined
                        }
                      >
                        {sessionLabel(g)}
                      </span>
                      {g.is_current && (
                        <span
                          style={{
                            color: "var(--ui-accent-primary)",
                            fontSize: 10,
                            flex: "0 0 auto",
                            whiteSpace: "nowrap",
                          }}
                        >
                          this session
                        </span>
                      )}
                    </span>
                    {/* A session has no one provider or model — its children
                        are where the breakdown is — but it does have a first
                        turn, and the route it opened on is what these two
                        cells name. Blank for a session with no rows yet. The
                        titles say "first turn": the cells sit under the same
                        headers a child row's aggregate does. */}
                    <span
                      style={{
                        padding: "5px 8px",
                        color: "var(--ui-text-secondary)",
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                      title={
                        g.first_turn_server_url
                          ? `First turn: ${g.first_turn_server_url}`
                          : undefined
                      }
                    >
                      {g.first_turn_server_url}
                    </span>
                    <span
                      style={{
                        padding: "5px 8px",
                        color: "var(--ui-text-primary)",
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                      title={
                        g.first_turn_model ? `First turn: ${g.first_turn_model}` : undefined
                      }
                    >
                      {g.first_turn_model}
                    </span>
                    <span
                      style={{
                        ...NUM_CELL,
                        color:
                          g.total_cost_cents > 0
                            ? "var(--ui-text-primary)"
                            : "var(--ui-text-muted)",
                        fontWeight: g.total_cost_cents > 0 ? 700 : 400,
                      }}
                    >
                      {costText(
                        g.total_cost_cents,
                        `$${(g.total_cost_cents / 100).toFixed(2)}`
                      )}
                    </span>
                    <span style={NUM_CELL}>{g.prompt_tokens.toLocaleString()}</span>
                    <span style={NUM_CELL}>{g.completion_tokens.toLocaleString()}</span>
                    <span style={NUM_CELL}>
                      {g.cache_hit_pct != null ? fmtPct(g.cache_hit_pct) : "—"}
                    </span>
                    <span style={NUM_CELL}>{fmtPer100m(g.cost_per_100m_cents)}</span>
                  </div>

                  {open && (
                    <>
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: tableCols,
                          fontSize: 11,
                          borderBottom: "1px solid var(--chrome-border)",
                        }}
                      >
                        <span />
                        <span />
                        <span />
                        <span
                          style={{
                            // Starts under the Prompt header: it is that column's
                            // detail, and starting it under Provider would leave
                            // the Prompt track blank beside it.
                            gridColumn: "4 / -1",
                            padding: "6px 8px",
                            color: "var(--ui-text-secondary)",
                            fontSize: 10,
                            lineHeight: 1.5,
                            whiteSpace: "pre-wrap",
                            maxHeight: 54,
                            overflow: "hidden",
                          }}
                          title={
                            g.initial_prompt?.trim()
                              ? g.initial_prompt
                              : isNoLongerOnDisk(g)
                                ? "No longer on disk"
                                : undefined
                          }
                        >
                          <strong style={{ color: "var(--ui-text-muted)" }}>
                            Initial prompt:
                          </strong>{" "}
                          {g.initial_prompt?.trim()
                            ? g.initial_prompt
                            : isNoLongerOnDisk(g)
                              ? "No longer on disk"
                              : "(not recorded)"}
                        </span>
                      </div>

                      {g.rows.map((r, i) => (
                        <SessionChildRow
                          key={`own-${g.session_id}-${i}`}
                          cols={tableCols}
                          lead=""
                          provider={r.server_url}
                          model={r.model}
                          row={r}
                        />
                      ))}

                      {g.subagents.length > 0 && (
                        <>
                          <div
                            style={{
                              display: "grid",
                              gridTemplateColumns: tableCols,
                              fontSize: 11,
                              borderBottom: "1px solid var(--chrome-border)",
                            }}
                          >
                            <span />
                            <span />
                            <span />
                            <span
                              style={{
                                gridColumn: "5 / -1",
                                padding: "4px 8px",
                                color: "var(--ui-text-muted)",
                                fontSize: 10,
                              }}
                            >
                              Subagents ({g.subagents.length})
                            </span>
                          </div>
                          {g.subagents.map((s) => (
                            <SessionChildRow
                              key={`sub-${g.session_id}-${s.subagent_id}-${s.server_url}-${s.model}`}
                              cols={tableCols}
                              lead={`#${s.subagent_id}`}
                              provider={s.server_url}
                              model={s.model}
                              row={s}
                            />
                          ))}
                        </>
                      )}
                    </>
                  )}
                </Fragment>
              );
            })
          ) : displayRows == null ? null : (
            displayRows.map(({ row, isTotal }, i) => (
              <div
                key={`${isTotal ? "total" : "detail"}-${row.year_month ?? ""}-${i}`}
                onClick={(e) =>
                  rowSelectionClick(
                    e,
                    isTotal && (row.session_paths ?? []).length > 0,
                    (extend) => togglePeriodSelection(row.year_month ?? "", extend),
                  )
                }
                style={{
                  display: "grid",
                  gridTemplateColumns: tableCols,
                  fontSize: 11,
                  cursor:
                    isTotal && (row.session_paths ?? []).length > 0 ? "pointer" : undefined,
                  borderTop: isTotal
                    ? "2px solid var(--chrome-border)"
                    : "none",
                  borderBottom:
                    i < displayRows.length - 1
                      ? "1px solid var(--chrome-border)"
                      : "none",
                  background: isTotal
                    ? "var(--chrome-bg-deep)"
                    : "transparent",
                }}
              >
                {showSelectCol &&
                  (isTotal ? (
                    renderSelectCell({
                      checked:
                        (row.session_paths ?? []).length > 0 &&
                        (row.session_paths ?? []).every((p) => selectedPaths.has(p)),
                      disabled: (row.session_paths ?? []).length === 0,
                      ariaLabel: `Select sessions for ${row.year_month ?? ""}`,
                      title: "No session files on disk for this period",
                      onToggle: (extend) => togglePeriodSelection(row.year_month ?? "", extend),
                    })
                  ) : (
                    <span />
                  ))}
                {dateHeader != null && (
                  <span style={{ padding: "5px 8px", color: "var(--ui-text-muted)", fontSize: 10 }}>
                    {row.year_month ?? ""}
                  </span>
                )}
                <span
                  style={{
                    padding: "5px 8px",
                    color: isTotal ? "var(--ui-text-primary)" : "var(--ui-text-secondary)",
                    fontWeight: isTotal ? 700 : 400,
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                  title={isTotal ? undefined : row.server_url}
                >
                  {isTotal ? "Total" : row.server_url}
                </span>
                <span
                  style={{
                    padding: "5px 8px",
                    color: "var(--ui-text-primary)",
                    fontWeight: isTotal ? 700 : 400,
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                  title={isTotal ? undefined : row.model}
                >
                  {isTotal ? "" : row.model}
                </span>
                <span
                  style={{
                    padding: "5px 8px",
                    textAlign: "right",
                    color:
                      isTotal || row.cost_cents > 0
                        ? "var(--ui-text-primary)"
                        : "var(--ui-text-muted)",
                    fontWeight: isTotal || row.cost_cents > 0 ? 700 : 400,
                  }}
                >
                  {costText(row.cost_cents, row.cost_label)}
                </span>
                <span
                  style={{
                    padding: "5px 8px",
                    textAlign: "right",
                    color: "var(--ui-text-muted)",
                    fontWeight: isTotal ? 700 : 400,
                  }}
                >
                  {row.prompt_tokens.toLocaleString()}
                </span>
                <span
                  style={{
                    padding: "5px 8px",
                    textAlign: "right",
                    color: "var(--ui-text-muted)",
                    fontWeight: isTotal ? 700 : 400,
                  }}
                >
                  {row.completion_tokens.toLocaleString()}
                </span>
                <span
                  style={{
                    padding: "5px 8px",
                    textAlign: "right",
                    color: "var(--ui-text-muted)",
                    fontWeight: isTotal ? 700 : 400,
                  }}
                >
                  {row.cache_hit_pct != null ? fmtPct(row.cache_hit_pct) : "—"}
                </span>
                <span
                  style={{
                    padding: "5px 8px",
                    textAlign: "right",
                    color: "var(--ui-text-muted)",
                    fontWeight: isTotal ? 700 : 400,
                  }}
                >
                  {fmtPer100m(row.cost_per_100m_cents)}
                </span>
              </div>
            ))
          )}
        </div>
        )}

        {view !== "limits" && deleteError != null && (
          <div
            role="alert"
            style={{
              marginTop: 8,
              fontSize: 11,
              color: "var(--ui-status-error)",
              whiteSpace: "pre-wrap",
            }}
          >
            {deleteError}
          </div>
        )}

        {view !== "limits" && selectedPaths.size > 0 && (
          <div
            style={{
              flexShrink: 0,
              display: "flex",
              alignItems: "center",
              gap: 6,
              marginTop: 8,
              padding: "6px 8px",
              border: "1px solid var(--chrome-border)",
              borderRadius: 6,
              fontSize: 11,
            }}
          >
            <span style={{ color: "var(--ui-text-muted)", marginRight: "auto" }}>
              {selectedPaths.size} selected
            </span>
            {confirmingDelete ? (
              <>
                <span style={{ color: "var(--ui-text-secondary)" }}>
                  Delete {selectedPaths.size} session{selectedPaths.size === 1 ? "" : "s"}?
                </span>
                <button
                  type="button"
                  disabled={deletingSessions}
                  onClick={deleteSelectedSessions}
                  style={{
                    padding: "4px 10px",
                    borderRadius: 4,
                    fontSize: 11,
                    fontFamily: "inherit",
                    cursor: "pointer",
                    background: "var(--ui-control-surface)",
                    color: "var(--ui-status-error)",
                    border: "1px solid var(--chrome-border)",
                  }}
                >
                  Confirm
                </button>
                <button
                  type="button"
                  disabled={deletingSessions}
                  onClick={() => setConfirmingDelete(false)}
                  style={{
                    padding: "4px 10px",
                    borderRadius: 4,
                    fontSize: 11,
                    fontFamily: "inherit",
                    cursor: "pointer",
                    background: "var(--ui-control-surface)",
                    color: "var(--ui-text-secondary)",
                    border: "1px solid var(--chrome-border)",
                  }}
                >
                  Cancel
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={deletingSessions}
                  onClick={() => setConfirmingDelete(true)}
                  style={{
                    padding: "4px 10px",
                    borderRadius: 4,
                    fontSize: 11,
                    fontFamily: "inherit",
                    cursor: "pointer",
                    background: "var(--ui-control-surface)",
                    color: "var(--ui-status-error)",
                    border: "1px solid var(--chrome-border)",
                  }}
                >
                  Delete
                </button>
                <button
                  type="button"
                  disabled={deletingSessions}
                  onClick={() => {
                    setSelectedPaths(new Set(allRowPaths));
                    setConfirmingDelete(false);
                  }}
                  style={{
                    padding: "4px 10px",
                    borderRadius: 4,
                    fontSize: 11,
                    fontFamily: "inherit",
                    cursor: "pointer",
                    background: "var(--ui-control-surface)",
                    color: "var(--ui-text-secondary)",
                    border: "1px solid var(--chrome-border)",
                  }}
                >
                  Select All
                </button>
                <button
                  type="button"
                  disabled={deletingSessions}
                  onClick={clearSelection}
                  style={{
                    padding: "4px 10px",
                    borderRadius: 4,
                    fontSize: 11,
                    fontFamily: "inherit",
                    cursor: "pointer",
                    background: "var(--ui-control-surface)",
                    color: "var(--ui-text-secondary)",
                    border: "1px solid var(--chrome-border)",
                  }}
                >
                  Clear selection
                </button>
              </>
            )}
            {deletingSessions && (
              <span style={{ color: "var(--ui-text-muted)" }}>Deleting…</span>
            )}
          </div>
        )}

        {view === "session" && range === "session" && (
          <div
            data-testid="session-month-toolbar"
            style={{
              flexShrink: 0,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 10,
              marginTop: 8,
              padding: "6px 8px",
              border: "1px solid var(--chrome-border)",
              borderRadius: 6,
              fontSize: 11,
            }}
          >
            <button
              type="button"
              aria-label="Previous month"
              disabled={!hasOlderSessions}
              onClick={() => {
                setMonthOffset((n) => n + 1);
                clearSelection();
                setDeleteError(null);
              }}
              style={{
                ...PAGER_BUTTON_STYLE,
                opacity: hasOlderSessions ? 1 : 0.45,
                cursor: hasOlderSessions ? "pointer" : "not-allowed",
              }}
            >
              ‹ Previous
            </button>
            <span
              aria-live="polite"
              style={{
                color: "var(--ui-text-primary)",
                minWidth: 120,
                textAlign: "center",
              }}
            >
              {monthLabel(viewedMonth)}
            </span>
            <button
              type="button"
              aria-label="Next month"
              disabled={monthOffset === 0}
              onClick={() => {
                setMonthOffset((n) => Math.max(0, n - 1));
                clearSelection();
                setDeleteError(null);
              }}
              style={{
                ...PAGER_BUTTON_STYLE,
                opacity: monthOffset === 0 ? 0.45 : 1,
                cursor: monthOffset === 0 ? "not-allowed" : "pointer",
              }}
            >
              Next ›
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
