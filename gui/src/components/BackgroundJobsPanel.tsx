import { useState } from "react";
import type { BackgroundJobDto } from "../types";
import { useBackgroundJobs } from "../hooks/useBackgroundJobs";
import {
  formatElapsed, isRunning, previewLines, runningJobs, sortJobs, statusLabel, summaryLine, collapseCommand,
} from "../lib/backgroundJobs";
import { zoomVh } from "../lib/viewportUnits";

const STATUS_COLOR: Record<string, string> = {
  running: "var(--ui-status-waiting)",
  finished: "var(--ui-status-favorite)",
  killed: "var(--ui-text-dim)",
};

/** Polls and renders; hidden while nothing runs. */
export function BackgroundJobsPanel({ sessionId }: { sessionId: string | null | undefined }) {
  return <BackgroundJobsView jobs={useBackgroundJobs(sessionId)} />;
}

export function BackgroundJobsView({ jobs }: { jobs: BackgroundJobDto[] }) {
  const [collapsed, setCollapsed] = useState(true);
  const [open, setOpen] = useState<number | null>(null);
  const running = runningJobs(jobs);
  if (running.length === 0) return null;

  const list = collapsed ? sortJobs(running) : sortJobs(jobs);
  const toggle = () => setCollapsed((c) => !c);

  return (
    <div
      aria-label="Background jobs"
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
        onClick={toggle}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            toggle();
          }
        }}
        style={{
          padding: "4px 12px",
          cursor: "pointer",
          userSelect: "none",
          color: collapsed ? "var(--ui-status-waiting)" : "var(--ui-text-primary)",
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
        }}
      >
        ⋮ {summaryLine(jobs)} {collapsed ? "▸" : "▾"}
      </div>

      <div
        role="list"
        aria-label={collapsed ? "Running background jobs" : "Background jobs"}
        style={{ padding: "0 12px 6px", maxHeight: `min(${zoomVh(0.5)}, 420px)`, overflowY: "auto" }}
      >
        {list.map((j) => (
          <JobRow
            key={j.id}
            job={j}
            expandable={!collapsed}
            open={!collapsed && open === j.id}
            onToggle={() => setOpen((o) => (o === j.id ? null : j.id))}
          />
        ))}
      </div>
    </div>
  );
}

function JobRow({
  job: j, expandable, open, onToggle,
}: { job: BackgroundJobDto; expandable: boolean; open: boolean; onToggle: () => void }) {
  const run = isRunning(j);
  const preview = run && !open ? previewLines(j.tail) : [];
  return (
    <div role="listitem" aria-label={`Background job ${j.id}`} style={{ opacity: run ? 1 : 0.6 }}>
      <div
        role={expandable ? "button" : undefined}
        tabIndex={expandable ? 0 : undefined}
        aria-expanded={expandable ? open : undefined}
        onClick={expandable ? onToggle : undefined}
        onKeyDown={expandable ? (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onToggle();
          }
        } : undefined}
        style={{
          display: "flex",
          gap: 8,
          padding: "2px 0",
          cursor: expandable ? "pointer" : "default",
          whiteSpace: "nowrap",
        }}
      >
        <span style={{ color: "var(--ui-role-assistant)" }}>#{j.id}</span>
        {expandable && (
          <span style={{ color: STATUS_COLOR[j.status] ?? "var(--ui-text-dim)" }}>{statusLabel(j)}</span>
        )}
        <span
          title={j.command}
          style={{
            color: "var(--ui-text-primary)", flex: 1, minWidth: 0,
            whiteSpace: "pre-wrap", overflowWrap: "anywhere",
          }}
        >
          {collapseCommand(j.command)}
        </span>
        <span style={{ marginLeft: "auto", flexShrink: 0, color: "var(--ui-text-dim)" }}>{formatElapsed(j.elapsedMs)}</span>
      </div>
      {preview.length > 0 && (
        <div
          aria-label={`Recent output of job ${j.id}`}
          style={{ paddingLeft: 16, fontSize: 10, lineHeight: 1.3, color: "var(--ui-text-dim)" }}
        >
          {preview.map((l, i) => (
            <div key={i} style={{ whiteSpace: "pre", overflow: "hidden", textOverflow: "ellipsis" }}>{l}</div>
          ))}
        </div>
      )}
      {open && (
        <pre
          aria-label={`Output of job ${j.id}`}
          style={{
            margin: "2px 0 4px",
            padding: "4px 8px",
            fontSize: 10,
            lineHeight: 1.25,
            color: "var(--ui-text-muted)",
            background: "var(--chrome-bg-surface)",
            whiteSpace: "pre-wrap",
            overflowX: "auto",
            maxHeight: 200,
            overflowY: "auto",
          }}
        >
          {j.tail || "(no output)"}
        </pre>
      )}
    </div>
  );
}
