import {
  formatElapsed, pollInterval, previewLines, runningJobs, sortJobs, statusLabel, summaryLine, truncateCommand,
  POLL_ACTIVE_MS, POLL_IDLE_MS,
} from "./backgroundJobs";
import type { BackgroundJobDto } from "../types";

const job = (id: number, over: Partial<BackgroundJobDto> = {}): BackgroundJobDto =>
  ({ id, command: `cmd ${id}`, status: "running", exitCode: null, elapsedMs: 0, tail: "", ...over });

test("sortJobs: running first, then by id", () => {
  const out = sortJobs([job(1, { status: "finished" }), job(3), job(2)]);
  expect(out.map((j) => j.id)).toEqual([2, 3, 1]);
});

test("runningJobs filters", () => {
  expect(runningJobs([job(1), job(2, { status: "killed" })]).map((j) => j.id)).toEqual([1]);
});

test("formatElapsed", () => {
  expect(formatElapsed(102_000)).toBe("1:42");
  expect(formatElapsed(999)).toBe("0:00");
});

test("truncateCommand collapses whitespace and clips", () => {
  expect(truncateCommand("a\n  b")).toBe("a b");
  expect(truncateCommand("x".repeat(100), 10)).toBe("xxxxxxxxx…");
});

test("summaryLine pluralizes, adds longest running time and failures", () => {
  expect(summaryLine([job(1, { elapsedMs: 102_000 })])).toBe("1 background job running · longest 1:42");
  expect(summaryLine([job(1, { elapsedMs: 5_000 }), job(2, { elapsedMs: 65_000 }),
    job(3, { status: "finished", exitCode: 2 }), job(4, { status: "finished", exitCode: 0 })]))
    .toBe("2 background jobs running · longest 1:05 · 1 failed");
});

test("statusLabel shows exit code for finished", () => {
  expect(statusLabel(job(1, { status: "finished", exitCode: 2 }))).toBe("exit 2");
  expect(statusLabel(job(1, { status: "killed" }))).toBe("killed");
});

test("pollInterval slows when nothing runs", () => {
  expect(pollInterval([job(1)])).toBe(POLL_ACTIVE_MS);
  expect(pollInterval([job(1, { status: "finished" })])).toBe(POLL_IDLE_MS);
});

test("previewLines keeps the last 3 non-blank lines, stripped", () => {
  expect(previewLines("a\nb\n\nc\x1b[31md\x1b[0m\n50%\r100%\n\n")).toEqual(["b", "cd", "100%"]);
  expect(previewLines("")).toEqual([]);
});
