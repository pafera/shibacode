// Live per-tab status for the Sidebar's Active Sessions rows: the last line the
// model or a subagent emitted, plus plan task progress. A plain Map, not a
// store, for the same reason as tabSnapshotRegistry: values are imperative
// closures over live pane state, not serializable data.
export interface TabStatus {
  /** Last non-empty output line, already truncated for the narrow sidebar. */
  line: string;
  /** Plan task counts from plan_update events; 0 when no plan is active. */
  done: number;
  total: number;
}

export const tabStatusRegistry = new Map<string, () => TabStatus>();

/** Last non-empty line of `text`, trimmed and truncated to `max` chars. */
export function lastOutputLine(text: string, max = 60): string {
  const lines = text.split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const t = lines[i].trim();
    if (t) return t.length > max ? `${t.slice(0, max - 1)}…` : t;
  }
  return "";
}

/** One-line render for a row: the output line, plus task counts when a plan exists. */
export function formatTabStatus(status: TabStatus | null): string {
  if (!status) return "";
  const counts = status.total > 0 ? `(${status.done}/${status.total} tasks)` : "";
  return [status.line.trim(), counts].filter(Boolean).join(" ");
}
