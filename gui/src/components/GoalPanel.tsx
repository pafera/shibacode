import { useCallback, useEffect, useState } from "react";
import { goalDetails, goalRunHistory } from "../bridge/commands";
import type { GoalDetailDto, GoalRunLogEntry } from "../types";
import { DialogButton } from "./DialogButton";
import { dialogBody, dialogPanel } from "./dialogChrome";
import { Tooltip } from "./Tooltip";
import { useEscapeClose } from "../hooks/useEscapeClose";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { formatDuration } from "../lib/statusFormat";
import { baseName } from "../lib/path";

/** Same 3s cadence the StatusBar polls `list_goals` on — the pill and this
 *  panel must not disagree about how many runs are live. */
const POLL_MS = 3000;

const HISTORY_LIMIT = 25;

/** invoke<T[]>()'s type param is a claim, not a check: a resolved `null`
 *  flows straight into `.length`. Mirrors StatusBar's own guard. */
function asArray<T>(value: T[] | null | undefined): T[] {
  return Array.isArray(value) ? value : [];
}

function elapsedLabel(startedAtMs: number): string {
  if (!startedAtMs) return "—";
  const secs = Math.max(0, (Date.now() - startedAtMs) / 1000);
  return formatDuration(secs);
}

/** Trailing path segment, with the full path kept in `title`. A worktree path
 *  is long and its only distinguishing part is the leaf. */
function leaf(path: string): string {
  return baseName(path);
}

function stageColor(stage: string): string {
  switch (stage) {
    case "done":
      return "var(--ui-status-favorite)";
    case "committing":
      return "var(--ui-accent-primary)";
    case "implementing":
      return "var(--ui-status-waiting)";
    default:
      return "var(--ui-accent-selected)";
  }
}

function outcomeColor(outcome: string): string {
  switch (outcome) {
    case "completed":
      return "var(--ui-status-favorite)";
    case "error":
      return "var(--ui-status-error)";
    default:
      return "var(--ui-status-waiting)";
  }
}

/** One label/value row. `mono` keeps a path or a SHA from being re-wrapped
 *  mid-token; `pre` is for captured command output. */
function Field({ label, children, mono, pre }: {
  label: string;
  children: React.ReactNode;
  mono?: boolean;
  pre?: boolean;
}) {
  return (
    <div style={{ display: "flex", gap: 8, marginBottom: 3, alignItems: "baseline" }}>
      <span style={{ color: "var(--ui-text-dim)", fontSize: 10, minWidth: 108, flexShrink: 0 }}>
        {label}
      </span>
      <span
        style={{
          fontSize: 11,
          color: "var(--ui-text-primary)",
          fontFamily: mono ? "var(--ui-mono)" : undefined,
          whiteSpace: pre ? "pre-wrap" : "normal",
          wordBreak: "break-word",
          minWidth: 0,
        }}
      >
        {children}
      </span>
    </div>
  );
}

/** Depth for one live run: the stage it is in, the branch and worktree it is
 *  using, the iteration it is on, and what the acceptance gate last said. */
function GoalRow({ g, expanded, onToggle }: {
  g: GoalDetailDto;
  expanded: boolean;
  onToggle: () => void;
}) {
  const iter =
    g.iteration != null && g.iteration_max != null ? `${g.iteration}/${g.iteration_max}` : null;
  const gateBad = g.acceptance_failures > 0 || g.acceptance_base === "failed";

  return (
    <div
      style={{
        border: "1px solid var(--chrome-border)",
        borderRadius: 6,
        marginBottom: 8,
        background: "var(--chrome-bg-deep)",
      }}
    >
      <button
        onClick={onToggle}
        aria-expanded={expanded}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          width: "100%",
          background: "none",
          border: "none",
          color: "inherit",
          font: "inherit",
          textAlign: "left",
          padding: "8px 10px",
          cursor: "pointer",
        }}
      >
        <span style={{ color: "var(--ui-text-dim)", fontSize: 10, width: 10 }}>
          {expanded ? "▾" : "▸"}
        </span>
        <span style={{ color: stageColor(g.stage), fontSize: 11, fontWeight: 600, minWidth: 92 }}>
          {g.stage}
          {iter ? ` ${iter}` : ""}
        </span>
        <Tooltip content={g.text} style={{ flex: 1, overflow: "hidden" }}>
        <span
          style={{
            flex: 1,
            fontSize: 11,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {g.text || g.branch}
        </span>
        </Tooltip>
        {gateBad && (
          <span style={{ color: "var(--ui-status-error)", fontSize: 10 }}>gate</span>
        )}
        <span style={{ color: "var(--ui-text-dim)", fontSize: 10 }}>{g.driver}</span>
        <span style={{ color: "var(--ui-text-dim)", fontSize: 10 }}>
          {elapsedLabel(g.started_at_ms)}
        </span>
      </button>

      {expanded && (
        <div style={{ padding: "2px 10px 10px 28px", borderTop: "1px solid var(--chrome-border)" }}>
          {g.stage_detail && <Field label="stage">{g.stage_detail}</Field>}
          <Field label="branch" mono>{g.branch}</Field>
          <Field label="worktree" mono>
            {g.worktree_path ? (
              <Tooltip content={g.worktree_path}><span>{leaf(g.worktree_path)}</span></Tooltip>
            ) : (
              <span style={{ color: "var(--ui-text-dim)" }}>none yet</span>
            )}
          </Field>
          {g.plan_path && <Field label="plan" mono>{g.plan_path}</Field>}
          {g.base_commit && (
            <Field label="base commit" mono>{g.base_commit.slice(0, 12)}</Field>
          )}
          <Field label="passes">
            verify {g.verify_iters} · review {g.review_iters}
            {g.max_iter > 0 ? ` · max ${g.max_iter}` : ""}
          </Field>
          {g.task_branches.length > 0 && (
            <Field label="task branches" mono>{g.task_branches.join(", ")}</Field>
          )}
          <Field label="acceptance">
            <span style={{ color: gateBad ? "var(--ui-status-error)" : "var(--ui-text-primary)" }}>
              base {g.acceptance_base}
              {g.acceptance_failures > 0
                ? ` · ${g.acceptance_failures} consecutive gate failure${g.acceptance_failures === 1 ? "" : "s"}`
                : " · no gate failures"}
            </span>
          </Field>
          {g.acceptance_inherited && (
            <Field label="inherited" pre>{g.acceptance_inherited}</Field>
          )}
          {g.acceptance_report && (
            <Field label="gate output" mono pre>{g.acceptance_report}</Field>
          )}
          {g.acceptance_base_output && (
            <Field label="base probe" mono pre>{g.acceptance_base_output}</Field>
          )}
          {g.base_errors != null && (
            <Field label="base errors">{g.base_errors}</Field>
          )}
          {(g.collapsed || g.task_mode || g.autonomous) && (
            <Field label="mode">
              {[
                g.task_mode ? "task" : null,
                g.autonomous ? "autonomous" : null,
                g.collapsed ? "front-run collapsed" : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </Field>
          )}
          {g.driver_notices.length > 0 && (
            <Field label="driver notices" pre>{g.driver_notices.join("\n")}</Field>
          )}
          {g.terminal_summary && <Field label="summary" pre>{g.terminal_summary}</Field>}
          {g.session_id && <Field label="session" mono>{g.session_id}</Field>}
          {g.detail_source === "registry-only" && (
            <div style={{ fontSize: 10, color: "var(--ui-text-dim)", marginTop: 6 }}>
              No run-state sidecar for this run — an autonomous `run_goal` run has no
              session id to key one by, so only what the registry holds is shown.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function GoalPanel({ onClose }: { onClose: () => void }) {
  useEscapeClose(true, onClose);
  const containerRef = useFocusTrap(true);
  const [live, setLive] = useState<GoalDetailDto[]>([]);
  const [history, setHistory] = useState<GoalRunLogEntry[]>([]);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const toggle = useCallback((branch: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(branch)) next.delete(branch);
      else next.add(branch);
      return next;
    });
  }, []);

  // Live rows poll; the run log is append-only and only grows at a terminal,
  // so it is read once per open rather than every tick.
  useEffect(() => {
    let cancelled = false;
    const poll = () => {
      goalDetails()
        .then((g) => {
          if (cancelled) return;
          setLive(asArray(g));
          setError(null);
          setLoading(false);
        })
        .catch((e) => {
          if (cancelled) return;
          setError(String(e));
          setLoading(false);
        });
    };
    poll();
    const id = window.setInterval(poll, POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    goalRunHistory(HISTORY_LIMIT)
      .then((h) => { if (!cancelled) setHistory(asArray(h)); })
      .catch(() => { if (!cancelled) setHistory([]); });
    return () => { cancelled = true; };
  }, []);

  // The first live run opens expanded: with one run there is nothing to choose
  // between, and the whole point of the panel is the depth.
  useEffect(() => {
    if (live.length === 1) setExpanded((p) => (p.size === 0 ? new Set([live[0].branch]) : p));
  }, [live]);

  return (
    <div
      ref={containerRef}
      onMouseDown={onClose}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.55)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 20,
      }}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Goal runs"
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
      >
        <div style={{ flexShrink: 0, display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
          <span style={{ fontSize: 14, fontWeight: 600 }}>
            Goal runs{live.length > 0 ? ` — ${live.length} live` : ""}
          </span>
          <DialogButton onClick={onClose} bg="var(--ui-control-surface)" style={{ padding: "4px 10px", fontWeight: 600 }}>✕</DialogButton>
        </div>

        <div style={{ ...dialogBody() }}>
          {loading && (
            <div style={{ fontSize: 11, color: "var(--ui-text-dim)", padding: "8px 0" }}>loading…</div>
          )}

          {error && (
            <div style={{ fontSize: 11, color: "var(--ui-status-error)", marginBottom: 8, whiteSpace: "pre-wrap" }}>
              {error}
            </div>
          )}

          {!loading && live.length === 0 && (
            <div style={{ fontSize: 11, color: "var(--ui-text-dim)", padding: "8px 0 12px" }}>
              No goal is running. Start one with <code>/goal &lt;brief&gt;</code> (or
              {" "}<code>/task &lt;brief&gt;</code> for the short loop).
            </div>
          )}

          {live.map((g) => (
            <GoalRow
              key={g.branch}
              g={g}
              expanded={expanded.has(g.branch)}
              onToggle={() => toggle(g.branch)}
            />
          ))}

          {history.length > 0 && (
            <>
              <div style={{ fontSize: 11, fontWeight: 600, margin: "14px 0 6px", color: "var(--ui-text-secondary)" }}>
                Finished autonomous runs
              </div>
              <div style={{ fontSize: 10, color: "var(--ui-text-dim)", marginBottom: 6 }}>
                From the append-only <code>goal_runs.jsonl</code> telemetry — <code>run_goal</code>{" "}
                invocations only; an interactive <code>/goal</code> is not recorded there.
              </div>
              {history.map((h, i) => (
                <div
                  key={i}
                  style={{
                    display: "flex",
                    gap: 8,
                    alignItems: "baseline",
                    padding: "4px 10px",
                    borderBottom: "1px solid var(--chrome-border)",
                    fontSize: 11,
                  }}
                >
                  <span style={{ color: outcomeColor(h.outcome), minWidth: 76 }}>{h.outcome}</span>
                  <Tooltip content={h.goal} style={{ flex: 1, overflow: "hidden" }}>
                  <span
                    style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                  >
                    {h.goal}
                  </span>
                  </Tooltip>
                  <span style={{ color: "var(--ui-text-dim)", fontSize: 10 }}>
                    {h.review_iters} review · {h.findings_total} findings
                  </span>
                  <span style={{ color: "var(--ui-text-dim)", fontSize: 10 }}>
                    {formatDuration(h.wall_ms / 1000)}
                  </span>
                  {h.stage_timed_out && (
                    <span style={{ color: "var(--ui-status-error)", fontSize: 10 }}>
                      {h.stage_timed_out} timed out
                    </span>
                  )}
                </div>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
