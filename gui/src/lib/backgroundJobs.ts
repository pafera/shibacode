import type { BackgroundJobDto } from "../types";
import { formatDuration } from "./statusFormat";

export const POLL_ACTIVE_MS = 1000;
export const POLL_IDLE_MS = 5000;

export const isRunning = (j: BackgroundJobDto) => j.status === "running";

export const runningJobs = (jobs: BackgroundJobDto[]) => jobs.filter(isRunning);

/** Running first, then by id. */
export function sortJobs(jobs: BackgroundJobDto[]): BackgroundJobDto[] {
  return [...jobs].sort((a, b) => Number(isRunning(b)) - Number(isRunning(a)) || a.id - b.id);
}

export const formatElapsed = (ms: number) => formatDuration(Math.floor(ms / 1000));

export const collapseCommand = (cmd: string) => cmd.replace(/\s+/g, " ").trim();

/** Collapse whitespace and clip to `max` chars. */
export function truncateCommand(cmd: string, max = 80): string {
  const one = collapseCommand(cmd);
  return one.length > max ? one.slice(0, max - 1) + "…" : one;
}

export const PREVIEW_LINES = 3;

/** Last `n` non-blank output lines, ANSI/control chars stripped; `\r` redraws keep the last frame. */
export function previewLines(tail: string, n = PREVIEW_LINES): string[] {
  return tail
    .split("\n")
    .map((l) => (l.split("\r").reverse().find((p) => p.trim()) ?? "")
      // eslint-disable-next-line no-control-regex
      .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "").replace(/\t/g, " ").replace(/[\x00-\x1f\x7f]/g, ""))
    .filter((l) => l.trim())
    .slice(-n);
}

/** "N background jobs running · longest 1:42 · 1 failed". */
export function summaryLine(jobs: BackgroundJobDto[]): string {
  const run = runningJobs(jobs);
  const n = run.length;
  const parts = [`${n} background ${n === 1 ? "job" : "jobs"} running`];
  if (n > 0) parts.push(`longest ${formatElapsed(Math.max(...run.map((j) => j.elapsedMs)))}`);
  const failed = jobs.filter((j) => j.status === "finished" && j.exitCode != null && j.exitCode !== 0).length;
  if (failed > 0) parts.push(`${failed} failed`);
  return parts.join(" · ");
}

export function statusLabel(j: BackgroundJobDto): string {
  if (j.status === "finished") return j.exitCode == null ? "finished" : `exit ${j.exitCode}`;
  return j.status;
}

export const pollInterval = (jobs: BackgroundJobDto[]) =>
  runningJobs(jobs).length > 0 ? POLL_ACTIVE_MS : POLL_IDLE_MS;
