import { windowRate, pushSample, summarize, newSubagentRow, tailLines, taskFromSpawnArgs, stopRunning, orderedRows } from "./subagentPanel";

test("windowRate caps interior gaps and decays on a stall", () => {
  const s = [0, 100, 200, 300, 400].map((t) => ({ time: t, count: 10 }));
  // 50 tokens over 0.4s + 0.1s tail
  expect(windowRate(s, 500)).toBe(100);
  // 4s later the trailing gap is uncapped → rate falls
  expect(windowRate(s, 4400)).toBeLessThan(15);
  // samples older than 10s drop out entirely
  expect(windowRate(s, 20_000)).toBe(0);
});

test("pushSample evicts samples older than the window", () => {
  const s = pushSample([{ time: 0, count: 5 }], 3, 10_001);
  expect(s).toEqual([{ time: 10_001, count: 3 }]);
});

test("summarize sums tokens over all rows, rates over running only, longest elapsed", () => {
  const a = { ...newSubagentRow(1, "m", "t", 0), promptTokens: 100, completionTokens: 10 };
  const b = { ...newSubagentRow(2, "m", "t", 5000), status: "done" as const, elapsedMs: 2000, promptTokens: 50, completionTokens: 5,
    outSamples: [{ time: 9900, count: 999 }] };
  const sum = summarize([a, b], 10_000);
  expect(sum).toMatchObject({ total: 2, running: 1, longestMs: 10_000, promptTokens: 150, completionTokens: 15, outPerSec: 0 });
});

test("tailLines keeps the last n non-empty lines", () => {
  expect(tailLines("a\n\nb\nc\n", 2)).toEqual(["b", "c"]);
});

test("taskFromSpawnArgs reads prompt, tolerates junk", () => {
  expect(taskFromSpawnArgs('{"prompt":"do x","background":true}')).toBe("do x");
  expect(taskFromSpawnArgs("{bad")).toBeNull();
  expect(taskFromSpawnArgs('{"task":"x"}')).toBeNull();
});

test("stopRunning freezes running rows only, and is identity when nothing runs", () => {
  const r = { 1: newSubagentRow(1, "m", "", 0) };
  const out = stopRunning(r, 3000);
  expect(out[1]).toMatchObject({ status: "stopped", elapsedMs: 3000 });
  expect(stopRunning(out, 9000)).toBe(out);
});

test("orderedRows: running first, then id", () => {
  const rows = { 3: newSubagentRow(3, "m", "", 0), 1: { ...newSubagentRow(1, "m", "", 0), status: "done" as const }, 2: newSubagentRow(2, "m", "", 0) };
  expect(orderedRows(rows).map((r) => r.id)).toEqual([2, 3, 1]);
});
