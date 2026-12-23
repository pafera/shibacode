import type { SubagentTokenSample } from "../types";

// Same rate window and stream-gap cap as the TUI.
export const RATE_WINDOW_MS = 10_000;
export const MAX_STREAM_GAP_MS = 1_000;
export const TAIL_LINES = 6;
export const ACTION_MAX = 160;

export type SubagentRowStatus = "running" | "done" | "stopped";

/** One subagent as the subagents panel shows it. */
export interface SubagentRow {
  id: number;
  model: string;
  /** spawn_subagent `prompt`; "" when unknown (run_goal / delegate_edit). */
  task: string;
  startedAt: number;
  status: SubagentRowStatus;
  action: string;
  toolCalls: number;
  promptTokens: number;
  completionTokens: number;
  /** Estimate: ceil(chars/4) per reasoning chunk. */
  reasoningTokens: number;
  outSamples: SubagentTokenSample[];
  rsnSamples: SubagentTokenSample[];
  /** Frozen run time; null while running. */
  elapsedMs: number | null;
  /** Priced cost in millicents; null for an unpriced route. */
  costMillicents: number | null;
  /** Last output lines, captured at done (subagentOutputs is dropped then). */
  tail: string[];
}

export function newSubagentRow(id: number, model: string, task: string, now: number): SubagentRow {
  return {
    id, model, task, startedAt: now, status: "running", action: "starting…",
    toolCalls: 0, promptTokens: 0, completionTokens: 0, reasoningTokens: 0,
    outSamples: [], rsnSamples: [], elapsedMs: null, costMillicents: null, tail: [],
  };
}

export function pushSample(samples: SubagentTokenSample[], count: number, now: number): SubagentTokenSample[] {
  return [...samples, { time: now, count }].filter((x) => now - x.time <= RATE_WINDOW_MS);
}

/** Windowed rate, as in the TUI: interior gaps capped, trailing gap not (decays on stall). */
export function windowRate(samples: SubagentTokenSample[], now: number): number {
  let tokens = 0;
  let activeMs = 0;
  let prev: number | null = null;
  for (const s of samples) {
    if (now - s.time > RATE_WINDOW_MS) continue;
    tokens += s.count;
    if (prev !== null) activeMs += Math.min(s.time - prev, MAX_STREAM_GAP_MS);
    prev = s.time;
  }
  if (prev === null) return 0;
  activeMs += now - prev;
  return Math.round(tokens / Math.max(activeMs / 1000, 0.2));
}

export function rowElapsedMs(r: SubagentRow, now: number): number {
  return r.elapsedMs ?? Math.max(0, now - r.startedAt);
}

/** Last `n` non-empty lines of accumulated output, scanning from the end. */
export function tailLines(text: string, n: number): string[] {
  const out: string[] = [];
  let end = text.length;
  while (out.length < n) {
    const nl = end > 0 ? text.lastIndexOf("\n", end - 1) : -1;
    const line = text.slice(nl + 1, end);
    if (line.trim().length > 0) out.push(line);
    if (nl < 0) break;
    end = nl;
  }
  return out.reverse();
}

/** Last `n` raw lines (empties kept) without splitting the whole text. */
export function tailRawLines(text: string, n: number): string[] {
  let idx = text.length;
  let from = 0;
  for (let i = 0; i < n; i++) {
    const nl = idx > 0 ? text.lastIndexOf("\n", idx - 1) : -1;
    if (nl < 0) return text.split("\n");
    idx = nl;
    from = nl + 1;
  }
  return text.slice(from).split("\n");
}

export function truncateAction(s: string): string {
  const one = s.replace(/\s+/g, " ");
  return one.length > ACTION_MAX ? one.slice(0, ACTION_MAX) + "…" : one;
}

/** The `prompt` arg of a spawn_subagent call, or null. */
export function taskFromSpawnArgs(argsJson: string): string | null {
  try {
    const v = JSON.parse(argsJson);
    return typeof v?.prompt === "string" ? v.prompt : null;
  } catch {
    return null;
  }
}

export interface SubagentSummary {
  total: number;
  running: number;
  longestMs: number;
  promptTokens: number;
  completionTokens: number;
  outPerSec: number;
  rsnPerSec: number;
  anyReasoning: boolean;
  /** Summed priced cost in millicents; null when no row was priced. */
  costMillicents: number | null;
}

export function summarize(rows: SubagentRow[], now: number): SubagentSummary {
  const sum: SubagentSummary = {
    total: rows.length, running: 0, longestMs: 0, promptTokens: 0,
    completionTokens: 0, outPerSec: 0, rsnPerSec: 0, anyReasoning: false, costMillicents: null,
  };
  for (const r of rows) {
    sum.longestMs = Math.max(sum.longestMs, rowElapsedMs(r, now));
    sum.promptTokens += r.promptTokens;
    sum.completionTokens += r.completionTokens;
    if (r.costMillicents != null) sum.costMillicents = (sum.costMillicents ?? 0) + r.costMillicents;
    if (r.reasoningTokens > 0) sum.anyReasoning = true;
    if (r.status === "running") {
      sum.running++;
      sum.outPerSec += windowRate(r.outSamples, now);
      sum.rsnPerSec += windowRate(r.rsnSamples, now);
    }
  }
  return sum;
}

/** Running first, then by id. */
export function orderedRows(rows: Record<number, SubagentRow>): SubagentRow[] {
  return Object.values(rows).sort(
    (a, b) => Number(b.status === "running") - Number(a.status === "running") || a.id - b.id,
  );
}

/** Mark every running row stopped (turn ended without subagent_done). */
export function stopRunning(rows: Record<number, SubagentRow>, now: number): Record<number, SubagentRow> {
  let changed = false;
  const next: Record<number, SubagentRow> = {};
  for (const [k, r] of Object.entries(rows)) {
    if (r.status === "running") {
      changed = true;
      next[Number(k)] = { ...r, status: "stopped", action: "stopped", elapsedMs: Math.max(0, now - r.startedAt) };
    } else {
      next[Number(k)] = r;
    }
  }
  return changed ? next : rows;
}
