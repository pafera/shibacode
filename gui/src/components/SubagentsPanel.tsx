import { useEffect, useMemo, useState } from "react";
import type { LiveState } from "../hooks/useAgentStream";
import {
  orderedRows, rowElapsedMs, tailLines, summarize, windowRate, TAIL_LINES, type SubagentRow, type SubagentSummary,
} from "../lib/subagentPanel";
import { overviewGridColumns } from "../lib/overview";
import { formatDollarCost, formatDuration } from "../lib/statusFormat";
import { toolColorVar } from "../theme/uiTheme";
import { formatTokenCount } from "./messages/SubagentBlock";
import { zoomVh } from "../lib/viewportUnits";
import { beginDockDrag, DockMenuButton } from "./DockControls";
import { consumeDockDragClick } from "../lib/dockDrag";
import { isSideEdge } from "../lib/dock";
import { useDockStore } from "../stores/dock";

const TICK_MS = 1000;

const STATUS: Record<SubagentRow["status"], { icon: string; color: string }> = {
  running: { icon: "→", color: "var(--ui-status-waiting)" },
  done:    { icon: "✔", color: "var(--ui-status-favorite)" },
  stopped: { icon: "■", color: "var(--ui-text-dim)" },
};

const secs = (ms: number) => Math.floor(ms / 1000);

/** The collapsed one-liner. Exported for tests. */
export function formatSummaryLine(s: SubagentSummary): string {
  const parts = [`${s.total} ${s.total === 1 ? "subagent" : "subagents"}`];
  if (s.running < s.total) parts.push(`${s.running} running`);
  parts.push(formatDuration(secs(s.longestMs)));
  parts.push(`${formatTokenCount(s.promptTokens)} in`);
  parts.push(`${formatTokenCount(s.completionTokens)} out`);
  parts.push(`${s.outPerSec} out/s`);
  if (s.anyReasoning) parts.push(`${s.rsnPerSec} rsn/s`);
  if (s.costMillicents != null) parts.push(formatDollarCost(s.costMillicents / 100_000));
  return parts.join(" · ");
}

/** A card's status line, e.g. `2:21 · 1268k in · 48.8k out · 0 out/s · 528 rsn/s · $0.16`. Exported for tests. */
export function formatStatusLine(r: SubagentRow, out: number, rsn: number, now: number): string {
  const running = r.status === "running";
  const parts = [
    formatDuration(Math.floor(rowElapsedMs(r, now) / 1000)),
    `${formatTokenCount(r.promptTokens)} in`,
    `${formatTokenCount(r.completionTokens)} out`,
  ];
  if (running) parts.push(`${out} out/s`);
  if (running && r.reasoningTokens > 0) parts.push(`${rsn} rsn/s`);
  if (r.costMillicents != null) parts.push(formatDollarCost(r.costMillicents / 100_000));
  return parts.join(" · ");
}

/** Re-render once a second while `active`, so clocks and rates stay live. */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

export function SubagentsPanel({
  rows,
  outputs,
  viewingId = null,
  onSelect,
}: {
  rows: LiveState["subagentRows"];
  outputs: LiveState["subagentOutputs"];
  /** Subagent whose transcript is open in the conversation area (highlighted card). */
  viewingId?: number | null;
  /** Open a card's transcript in the conversation area. */
  onSelect?: (id: number) => void;
}) {
  const [collapsed, setCollapsed] = useState(true);
  // A left/right strip is narrow: one card per row instead of a grid.
  const side = isSideEdge(useDockStore((s) => s.panels.subagents.edge));
  const list = useMemo(() => orderedRows(rows), [rows]);
  const anyRunning = list.some((r) => r.status === "running");
  const now = useNow(anyRunning);

  if (!anyRunning) return null;

  const sum = summarize(list, now);
  const toggle = () => setCollapsed((c) => !c);

  return (
    <div
      aria-label="Subagents"
      style={{
        borderTop: "1px solid var(--chrome-border)",
        background: "var(--chrome-bg-deep)",
        fontSize: 12,
        fontFamily: "var(--ui-mono)",
        flexShrink: 0,
      }}
    >
      <div
        role="button"
        tabIndex={0}
        aria-expanded={!collapsed}
        onMouseDown={(e) => beginDockDrag("subagents", e)}
        onClick={() => {
          if (consumeDockDragClick()) return;
          toggle();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            toggle();
          }
        }}
        style={{
          padding: "4px 12px",
          display: "flex",
          gap: 6,
          cursor: "pointer",
          userSelect: "none",
          color: collapsed ? "var(--ui-status-waiting)" : "var(--ui-text-primary)",
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
        }}
      >
        <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
          ⋮ {formatSummaryLine(sum)} {collapsed ? "▸" : "▾"}
        </span>
        <span style={{ marginLeft: "auto", display: "inline-flex" }}>
          <DockMenuButton id="subagents" />
        </span>
      </div>

      {/* Capped so many subagents scroll in-panel instead of pushing the
          composer off-screen; the dock divider above/beside replaces the
          panel's own resize handle. */}
      {!collapsed && (
        <div
          role="list"
          aria-label="Running subagents"
          style={{
            display: "grid",
            gridTemplateColumns: side
              ? "minmax(0, 1fr)"
              : `repeat(${overviewGridColumns(list.length)}, minmax(0, 1fr))`,
            gap: 8,
            padding: "6px 12px 8px",
            // A side panel fills the frame, so its own box scrolls; a short
            // top/bottom row still caps the list so the composer stays visible.
            maxHeight: side ? undefined : `min(${zoomVh(0.5)}, 420px)`,
            overflowY: "auto",
          }}
        >
          {list.map((r) => (
            <SubagentCard
              key={r.id}
              row={r}
              now={now}
              liveText={outputs[r.id]?.text ?? null}
              selected={viewingId === r.id}
              onSelect={onSelect}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function SubagentCard({
  row: r,
  now,
  liveText,
  selected,
  onSelect,
}: {
  row: SubagentRow;
  now: number;
  liveText: string | null;
  selected: boolean;
  onSelect?: (id: number) => void;
}) {
  const st = STATUS[r.status];
  const running = r.status === "running";
  const out = running ? windowRate(r.outSamples, now) : 0;
  const rsn = running ? windowRate(r.rsnSamples, now) : 0;
  const tail = liveText != null
    ? tailLines(liveText, TAIL_LINES)
    : r.tail;
  const toolMatch = r.action.match(/^(\w+)\(/);

  const stats = formatStatusLine(r, out, rsn, now);

  return (
    <div
      role="listitem"
      aria-label={`Subagent ${r.id}`}
      style={{
        display: "flex",
        flexDirection: "column",
        minWidth: 0,
        borderRadius: 6,
        border: selected
          ? "1px solid var(--ui-accent-selected)"
          : running
            ? "1px solid var(--ui-accent-primary)"
            : "1px solid var(--ui-control-surface)",
        background: "var(--chrome-bg-surface)",
        opacity: running ? 1 : 0.6,
        overflow: "hidden",
      }}
    >
      <button
        type="button"
        aria-label={`Open subagent ${r.id} transcript`}
        aria-pressed={selected}
        onClick={() => onSelect?.(r.id)}
        style={{
          all: "unset",
          boxSizing: "border-box",
          display: "flex",
          flexDirection: "column",
          minWidth: 0,
          width: "100%",
          cursor: "pointer",
          fontFamily: "inherit",
          fontSize: "inherit",
          color: "inherit",
        }}
      >
      {/* Header: status · #id · model · tool count */}
      <div style={{ display: "flex", gap: 6, padding: "4px 8px", borderBottom: "1px solid var(--ui-control-surface)" }}>
        <span style={{ color: st.color, fontWeight: "bold" }}>[{st.icon}]</span>
        <span style={{ color: "var(--ui-role-assistant)" }}>#{r.id}</span>
        <span style={{ color: "var(--ui-text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 }}>
          {r.model}
        </span>
        <span style={{ marginLeft: "auto", color: "var(--ui-text-dim)" }}>
          {r.toolCalls} {r.toolCalls === 1 ? "tool" : "tools"}
        </span>
      </div>

      {/* Task: the spawn prompt, clamped to 2 lines; full text on hover */}
      <div
        title={r.task || undefined}
        style={{
          padding: "4px 8px 0",
          color: "var(--ui-text-primary)",
          overflow: "hidden",
          display: "-webkit-box",
          WebkitLineClamp: 2,
          WebkitBoxOrient: "vertical",
        }}
      >
        {r.task || <span style={{ color: "var(--ui-text-dim)", fontStyle: "italic" }}>(no task text)</span>}
      </div>

      <div style={{ padding: "2px 8px", color: "var(--ui-text-dim)", fontSize: 11 }}>{stats}</div>

      {/* Current action, colored by tool like SubagentBlock */}
      <div
        style={{
          padding: "0 8px 4px",
          color: toolMatch ? toolColorVar(toolMatch[1]) : "var(--ui-text-secondary)",
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
        }}
      >
        {r.action}
      </div>

      {/* Live tail: the Overview-thumbnail analogue */}
      {tail.length > 0 && (
        <pre
          aria-hidden="true"
          style={{
            margin: 0,
            padding: "4px 8px",
            fontSize: 10,
            lineHeight: 1.25,
            color: "var(--ui-text-muted)",
            background: "var(--chrome-bg-deep)",
            whiteSpace: "pre",
            overflow: "hidden",
            borderTop: "1px solid var(--ui-control-surface)",
          }}
        >
          {tail.join("\n")}
        </pre>
      )}
      </button>
    </div>
  );
}
