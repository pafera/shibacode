import { memo, useState, useRef, useEffect, useMemo } from "react";
import { Tooltip } from "../Tooltip";
import { toolColorVar } from "../../theme/uiTheme";
import { formatDuration } from "../../lib/statusFormat";
import { tailRawLines } from "../../lib/subagentPanel";
import { zoomVh } from "../../lib/viewportUnits";
import { useFindHit } from "../../lib/findContext";

// Collapsed body is 8em tall; render only the tail.
const COLLAPSED_LINES = 8;

export interface SubagentOutput {
  text: string;
  thinking: string;
  tokenCount: { prompt: number; completion: number } | null;
}

function renderColoredLine(line: string): React.ReactNode {
  const toolCallMatch = line.match(/^⎿ (\w+)/);
  if (toolCallMatch) {
    const name = toolCallMatch[1];
    const rest = line.slice(toolCallMatch[0].length);
    return (
      <span>
        <span style={{ color: toolColorVar(name) }}>⎿ {name}</span>
        {rest}
      </span>
    );
  }
  if (line.startsWith("  (ok) ")) {
    return (
      <span>
        <span style={{ color: "var(--ui-status-favorite)" }}>(ok)</span>
        {line.slice(7)}
      </span>
    );
  }
  if (line.startsWith("  (error) ")) {
    return (
      <span>
        <span style={{ color: "var(--ui-status-error)" }}>(error)</span>
        {line.slice(10)}
      </span>
    );
  }
  return line;
}

export function formatTokenCount(n: number): string {
  if (n < 1000) return `${n}`;
  if (n < 100_000) return `${(n / 1000).toFixed(1)}k`;
  return `${Math.round(n / 1000)}k`;
}

/**
 * Seconds since `startedAt`, re-rendered once a second while `active`. Owned here
 * (not a parent) so only the header re-renders per tick, not the streaming output body.
 */
function useElapsedSeconds(startedAt: number | null, active: boolean): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active || startedAt == null) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active, startedAt]);
  if (startedAt == null) return null;
  return Math.max(0, Math.floor((now - startedAt) / 1000));
}

export const SubagentBlock = memo(function SubagentBlock({
  label,
  output,
  tps,
  startedAt,
  running = true,
}: {
  label: string;
  output: SubagentOutput | null;
  tps: number | null;
  /** Epoch ms the subagent started, for the live run-time readout. */
  startedAt: number;
  /** Ticks the run-time readout only while true. */
  running?: boolean;
}) {
  const [toggled, setExpanded] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const userScrolledUpRef = useRef(false);
  const elapsed = useElapsedSeconds(startedAt, running);

  const text = output?.text ?? "";
  const expanded = useFindHit(text) || toggled;
  const thinking = output?.thinking ?? "";
  const tokenCount = output?.tokenCount ?? null;
  const hasOutput = text.length > 0;
  const isThinking = thinking.length > 0;

  const lines = useMemo(
    () => (expanded ? text.split("\n") : tailRawLines(text, COLLAPSED_LINES)),
    [text, expanded],
  );
  const toggleHint = expanded ? " ▴" : " ▾";

  const statusParts: string[] = [];
  // Run time leads: distinguishes a quiet subagent that's working from one that's wedged.
  if (elapsed != null) {
    statusParts.push(formatDuration(elapsed));
  }
  if (isThinking) {
    statusParts.push("thinking…");
  }
  if (tokenCount) {
    const p = formatTokenCount(tokenCount.prompt);
    const c = formatTokenCount(tokenCount.completion);
    statusParts.push(`${p} in · ${c} out`);
  }
  if (tps != null && tps > 0) {
    statusParts.push(`${Math.floor(tps)} out/s`);
  }
  const statusText = statusParts.length > 0 ? statusParts.join("  ") : "";

  function handleScroll() {
    const el = scrollRef.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight <= 32;
    userScrolledUpRef.current = !atBottom;
  }

  // Runs on new text / toggle to keep the newest line visible. overflow:hidden still honors a programmatic scrollTop when collapsed;
  // when expanded, respect a user who scrolled up.
  useEffect(() => {
    if (expanded && userScrolledUpRef.current) return;
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [text, expanded]);

  return (
    <div
      className="subagent-block"
      style={{
        border: "1px solid var(--chrome-border)",
        borderRadius: 6,
        margin: "4px 0",
        // Clips the scrollable body to the rounded border.
        overflow: "hidden",
        cursor: "pointer",
      }}
      onClick={() => setExpanded((e) => !e)}
    >
      <div
        style={{
          background: "var(--chrome-bg-surface)",
          padding: "4px 10px",
          fontSize: 11,
          color: "var(--ui-role-assistant)",
          fontFamily: "var(--ui-mono)",
          borderBottom: "1px solid var(--chrome-border)",
          userSelect: "none",
          display: "flex",
          alignItems: "center",
          gap: 8,
        }}
      >
        <span>subagent: {label}</span>
        {statusText && (
          <span
            style={{
              color: isThinking ? "var(--ui-accent)" : "var(--ui-control-surface)",
              fontSize: 10,
            }}
          >
            {statusText}
          </span>
        )}
        <span style={{ color: "var(--ui-control-surface)", fontSize: 10, marginLeft: "auto" }}>
          {toggleHint}
        </span>
      </div>
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        style={{
          padding: "8px 10px",
          fontFamily: "var(--ui-mono)",
          fontSize: 12,
          whiteSpace: "pre-wrap",
          color: "var(--ui-text)",
          lineHeight: 1.4,
          // overflowAnchor:none prevents scroll anchoring from fighting the programmatic scrollTop.
          overflowY: expanded ? "auto" : "hidden",
          overflowAnchor: "none",
          height: expanded ? "auto" : "8em",
          maxHeight: expanded ? zoomVh(0.6) : undefined,
        }}
      >
        {!hasOutput ? (
          isThinking ? (
            <span style={{ color: "var(--ui-accent)", fontStyle: "italic" }}>
              thinking…
            </span>
          ) : (
            <span style={{ color: "var(--ui-control-surface)", fontStyle: "italic" }}>
              (waiting for subagent output…)
            </span>
          )
        ) : (
          lines.map((line, i) => (
            <div key={i}>{renderColoredLine(line)}</div>
          ))
        )}
      </div>
    </div>
  );
});

/**
 * One-line trace a finished subagent leaves behind, in place of its live block.
 * Mirrors the TUI's `render_subagent_summary` (same fields/order/wording) so
 * transcripts read the same across frontends.
 */
export const SubagentSummaryLine = memo(function SubagentSummaryLine({
  subagentId,
  model,
  elapsedMs,
  toolCallCount,
  promptTokens,
  completionTokens,
}: {
  subagentId: number;
  model: string;
  elapsedMs: number;
  toolCallCount: number;
  promptTokens: number;
  completionTokens: number;
}) {
  const elapsed = formatDuration(Math.round(elapsedMs / 1000));
  return (
    <Tooltip content={model} style={{ display: "flex" }}>
      <div
        className="subagent-summary"
        style={{
          fontFamily: "var(--ui-mono)",
          fontSize: 11,
          color: "var(--ui-text-dim)",
          padding: "2px 10px",
          margin: "4px 0",
          display: "flex",
          gap: 8,
          alignItems: "baseline",
        }}
      >
        <span style={{ color: "var(--ui-role-assistant)" }}>⋮ sub:{subagentId}</span>
        <span>
          done in {elapsed} · {toolCallCount} tool calls · {formatTokenCount(promptTokens)} in ·{" "}
          {formatTokenCount(completionTokens)} out
        </span>
      </div>
    </Tooltip>
  );
});
