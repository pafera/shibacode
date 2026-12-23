import { useEffect, useState } from "react";
import type { TurnInfo } from "../types";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { DialogButton } from "./DialogButton";
import { dialogBody, dialogPanel } from "./dialogChrome";
import { useEscapeClose } from "../hooks/useEscapeClose";

function formatDuration(ms: number): string {
  if (ms < 1_000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1_000).toFixed(1)}s`;
  const min = Math.floor(ms / 60_000);
  const sec = Math.round((ms % 60_000) / 1_000);
  return sec > 0 ? `${min}m ${sec}s` : `${min}m`;
}

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function formatCacheRate(hit: number | null, prompt: number): string {
  if (hit == null || prompt === 0) return "—";
  return `${Math.round((hit / prompt) * 100)}%`;
}

function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString("en-US", { hour12: false });
}

export function TurnsModal({
  turnHistory,
  onClose,
}: {
  turnHistory: TurnInfo[];
  onClose: () => void;
}) {
  const containerRef = useFocusTrap(true);

  const [expandedIndex, setExpandedIndex] = useState<number | null>(null);

  // Enter isn't bound here: `data-autofocus` focuses the Close button, and the browser activates it on Enter.
  useEscapeClose(true, onClose);

  const toggleRow = (idx: number) => {
    setExpandedIndex((prev) => (prev === idx ? null : idx));
  };

  const totalElapsed = turnHistory.reduce((s, t) => s + t.elapsed_ms, 0);
  const totalTools = turnHistory.reduce((s, t) => s + t.tool_call_count, 0);
  const totalPromptTokens = turnHistory.reduce((s, t) => s + t.prompt_tokens, 0);
  const totalCompletionTokens = turnHistory.reduce((s, t) => s + t.completion_tokens, 0);
  const totalCacheHits = turnHistory.reduce(
    (s, t) => s + (t.prompt_cache_hit_tokens ?? 0),
    0,
  );
  const totalSubagentWait = turnHistory.reduce((s, t) => s + t.subagent_wait_ms, 0);
  const totalApprovalWait = turnHistory.reduce((s, t) => s + t.approval_wait_ms, 0);
  const totalCompactions = turnHistory.reduce((s, t) => s + t.compaction_count, 0);
  const totalStaleBytes = turnHistory.reduce((s, t) => s + t.stale_bytes_reclaimed, 0);
  const totalCachedHits = turnHistory.reduce((s, t) => s + t.cross_turn_cache_hits, 0);
  const totalCachedBytes = turnHistory.reduce((s, t) => s + t.cross_turn_bytes_saved, 0);
  const totalCollapseTokens = turnHistory.reduce(
    (s, t) => s + (t.provider_cache_collapse_tokens ?? 0),
    0,
  );
  const totalCollapses = turnHistory.reduce((s, t) => s + (t.provider_cache_collapses ?? 0), 0);
  const totalRetries = turnHistory.reduce((s, t) => s + t.retry_count, 0);
  const totalEditRecoveries = turnHistory.reduce((s, t) => s + t.edit_tolerant_recoveries, 0);
  const totalJsonRepairs = turnHistory.reduce((s, t) => s + t.json_repairs_applied, 0);
  const totalToolErrors = turnHistory.reduce((s, t) => s + t.tool_errors, 0);
  const totalToolTimeouts = turnHistory.reduce((s, t) => s + t.tool_timeouts, 0);
  const totalNoProgress = turnHistory.reduce((s, t) => s + t.no_progress_round_trips, 0);

  const GRID_COLS = "40px minmax(120px, 2fr) 80px 60px 100px 100px 70px 80px";

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-label="Turn history"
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
          <span style={{ fontSize: 14, fontWeight: 600 }}>Turn History</span>
          <DialogButton
            autoFocus
            onClick={onClose}
            bg="var(--ui-control-surface)"
            style={{ padding: "4px 10px", fontWeight: 600 }}
          >
            ✕
          </DialogButton>
        </div>

        <div style={{ ...dialogBody({ border: "1px solid var(--chrome-border)", borderRadius: 6 }) }}>
          <div
            style={{
              position: "sticky",
              top: 0,
              zIndex: 2,
              display: "grid",
              gridTemplateColumns: GRID_COLS,
              background: "var(--chrome-bg-deep)",
              borderBottom: "1px solid var(--chrome-border)",
              fontSize: 11,
              fontWeight: 600,
            }}
          >
            <span style={{ padding: "6px 8px", color: "var(--ui-text-secondary)" }}>#</span>
            <span style={{ padding: "6px 8px", color: "var(--ui-text-secondary)" }}>Prompt</span>
            <span style={{ padding: "6px 8px", color: "var(--ui-text-secondary)", textAlign: "right" }}>Elapsed</span>
            <span style={{ padding: "6px 8px", color: "var(--ui-text-secondary)", textAlign: "right" }}>Tools</span>
            <span style={{ padding: "6px 8px", color: "var(--ui-text-secondary)", textAlign: "right" }}>Tokens IN/OUT</span>
            <span style={{ padding: "6px 8px", color: "var(--ui-text-secondary)", textAlign: "right" }}>Cache %</span>
            <span style={{ padding: "6px 8px", color: "var(--ui-text-secondary)", textAlign: "right" }}>Subagent</span>
            <span style={{ padding: "6px 8px", color: "var(--ui-text-secondary)", textAlign: "right" }}>Cost</span>
          </div>

          {turnHistory.map((turn) => {
            const isExpanded = expandedIndex === turn.index;
            return (
              <div key={turn.index}>
                <div
                  onClick={() => toggleRow(turn.index)}
                  style={{
                    display: "grid",
                    gridTemplateColumns: GRID_COLS,
                    alignItems: "baseline",
                    cursor: "pointer",
                    fontSize: 12,
                    borderBottom: "1px solid var(--chrome-border)",
                    background: isExpanded ? "var(--ui-hover-bg)" : "transparent",
                    color: isExpanded ? "var(--ui-hover-text)" : "var(--ui-text-primary)",
                  }}
                >
                  <span style={{ padding: "6px 8px", color: "var(--ui-text-dim)" }}>{turn.index}</span>
                  <span
                    style={{
                      padding: "6px 8px",
                      color: "var(--ui-accent-primary)",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {truncatePrompt(turn.prompt)}
                  </span>
                  <span style={{ padding: "6px 8px", textAlign: "right", color: "var(--ui-text-dim)" }}>
                    {formatDuration(turn.elapsed_ms)}
                  </span>
                  <span style={{ padding: "6px 8px", textAlign: "right", color: "var(--ui-text-dim)" }}>
                    {turn.tool_call_count}
                  </span>
                  <span style={{ padding: "6px 8px", textAlign: "right", color: "var(--ui-text-dim)" }}>
                    {formatTokens(turn.prompt_tokens)} / {formatTokens(turn.completion_tokens)}
                  </span>
                  <span style={{ padding: "6px 8px", textAlign: "right", color: "var(--ui-text-dim)" }}>
                    {formatCacheRate(turn.prompt_cache_hit_tokens, turn.prompt_tokens)}
                  </span>
                  <span style={{ padding: "6px 8px", textAlign: "right", color: "var(--ui-text-dim)" }}>
                    {formatDuration(turn.subagent_wait_ms)}
                  </span>
                  <span style={{ padding: "6px 8px", textAlign: "right", color: "var(--ui-text-dim)" }}>
                    {turn.cost_cents != null ? `$${(turn.cost_cents / 100).toFixed(2)}` : "—"}
                  </span>
                </div>

                {isExpanded && (
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "1fr",
                      gap: 4,
                      padding: "10px 12px",
                      borderBottom: "1px solid var(--chrome-border)",
                      background: "var(--ui-hover-bg)",
                      fontSize: 11,
                      color: "var(--ui-text-secondary)",
                    }}
                  >
                    <div>
                      <span style={{ color: "var(--ui-text-muted)", fontWeight: 600 }}>Prompt:</span>
                      <div
                        style={{
                          whiteSpace: "pre-wrap",
                          wordBreak: "break-word",
                          marginTop: 2,
                          maxHeight: 120,
                          overflowY: "auto",
                          color: "var(--ui-text-primary)",
                        }}
                      >
                        {turn.prompt}
                      </div>
                    </div>

                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))",
                        gap: "4px 12px",
                        marginTop: 6,
                      }}
                    >
                      <DetailItem label="Started at" value={formatTimestamp(turn.started_at)} />
                      <DetailItem label="LLM wait" value={formatDuration(turn.llm_wait_ms)} />
                      <DetailItem label="Tool exec" value={formatDuration(turn.tool_exec_ms)} />
                      <DetailItem label="Subagent wait" value={formatDuration(turn.subagent_wait_ms)} />
                      <DetailItem label="Approval wait" value={formatDuration(turn.approval_wait_ms)} />
                      <DetailItem label="Round trips" value={String(turn.round_trip_count)} />
                      <DetailItem label="Model" value={turn.model} />
                      <DetailItem label="Compactions" value={String(turn.compaction_count)} />
                      <DetailItem label="Tokens saved" value={formatTokens(turn.compaction_tokens_saved)} />
                      <DetailItem label="Stale bytes" value={formatTokens(turn.stale_bytes_reclaimed)} />
                      <DetailItem
                        label="Cached hits"
                        value={`${turn.cross_turn_cache_hits} (${formatTokens(turn.cross_turn_bytes_saved)}B)`}
                      />
                      <DetailItem
                        label="Provider collapse"
                        value={
                          turn.provider_cache_collapse_tokens > 0
                            ? `${formatTokens(turn.provider_cache_collapse_tokens)} re-billed` +
                              (turn.provider_cache_collapses > 0
                                ? ` (${turn.provider_cache_collapses}\u00d7)`
                                : " (tail)")
                            : "—"
                        }
                      />
                      <DetailItem label="Retries" value={String(turn.retry_count)} />
                      <DetailItem label="Edit recoveries" value={String(turn.edit_tolerant_recoveries)} />
                      <DetailItem label="JSON repairs" value={String(turn.json_repairs_applied)} />
                      <DetailItem
                        label="Tool errors"
                        value={
                          turn.tool_timeouts > 0
                            ? `${turn.tool_errors} (${turn.tool_timeouts} timeout)`
                            : String(turn.tool_errors)
                        }
                      />
                      <DetailItem label="No-progress trips" value={String(turn.no_progress_round_trips)} />
                      <DetailItem label="Context peak" value={formatTokens(turn.context_peak_tokens)} />
                      <DetailItem
                        label="Reasoning tokens"
                        value={turn.reasoning_tokens != null ? formatTokens(turn.reasoning_tokens) : "—"}
                      />
                      <DetailItem label="End reason" value={turn.turn_end_reason ?? "—"} />
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          {turnHistory.length > 0 && (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: GRID_COLS,
                alignItems: "baseline",
                fontSize: 12,
                fontWeight: 600,
                background: "var(--chrome-bg-deep)",
                borderTop: "2px solid var(--chrome-border)",
                position: "sticky",
                bottom: 0,
              }}
            >
              <span style={{ padding: "6px 8px", color: "var(--ui-text-secondary)" }} />
              <span style={{ padding: "6px 8px", color: "var(--ui-text-secondary)" }}>Totals</span>
              <span style={{ padding: "6px 8px", textAlign: "right", color: "var(--ui-text-secondary)" }}>
                {formatDuration(totalElapsed)}
              </span>
              <span style={{ padding: "6px 8px", textAlign: "right", color: "var(--ui-text-secondary)" }}>
                {totalTools}
              </span>
              <span style={{ padding: "6px 8px", textAlign: "right", color: "var(--ui-text-secondary)" }}>
                {formatTokens(totalPromptTokens)} / {formatTokens(totalCompletionTokens)}
              </span>
              <span style={{ padding: "6px 8px", textAlign: "right", color: "var(--ui-text-secondary)" }}>
                {formatCacheRate(totalCacheHits, totalPromptTokens)}
              </span>
              <span style={{ padding: "6px 8px", textAlign: "right", color: "var(--ui-text-secondary)" }}>
                {formatDuration(totalSubagentWait)}
              </span>
              <span style={{ padding: "6px 8px", textAlign: "right", color: "var(--ui-text-secondary)" }}>
                {(() => {
                  const total = turnHistory.reduce((s, t) => s + (t.cost_cents ?? 0), 0);
                  return `$${(total / 100).toFixed(2)}`;
                })()}
              </span>
            </div>
          )}
        </div>

        {turnHistory.length > 0 && (
          <div
            style={{
              flexShrink: 0,
              display: "flex",
              gap: 16,
              flexWrap: "wrap",
              marginTop: 8,
              fontSize: 11,
              color: "var(--ui-text-dim)",
            }}
          >
            <span>Compactions: {totalCompactions}</span>
            <span>Stale: {formatTokens(totalStaleBytes)} B</span>
            <span>Cached: {totalCachedHits} ({formatTokens(totalCachedBytes)} B)</span>
            <span>Approval wait: {formatDuration(totalApprovalWait)}</span>
            {totalCollapseTokens > 0 && (
              <span style={{ color: "var(--ui-warn, #d08770)" }}>
                Provider collapse: {formatTokens(totalCollapseTokens)} re-billed
                {totalCollapses > 0 ? ` (${totalCollapses}\u00d7)` : " (tail)"}
              </span>
            )}
            <span>Retries: {totalRetries}</span>
            <span>Edit recoveries: {totalEditRecoveries}</span>
            <span>JSON repairs: {totalJsonRepairs}</span>
            <span>Tool errors: {totalToolErrors}{totalToolTimeouts > 0 ? ` (${totalToolTimeouts} timeout)` : ""}</span>
            <span>No-progress trips: {totalNoProgress}</span>
            <span>Turns: {turnHistory.length}</span>
          </div>
        )}
      </div>
    </div>
  );
}

function DetailItem({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: "flex", gap: 4 }}>
      <span style={{ color: "var(--ui-text-muted)", whiteSpace: "nowrap" }}>{label}:</span>
      <span style={{ color: "var(--ui-text-primary)", wordBreak: "break-all" }}>{value}</span>
    </div>
  );
}

function truncatePrompt(text: string, maxLen = 60): string {
  if (text.length <= maxLen) return text;
  return text.slice(0, maxLen) + "…";
}
