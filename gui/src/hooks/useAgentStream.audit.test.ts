import { liveReducer, emptyLive } from "./useAgentStream";

const approval = {
  kind: "tool_approval_requested", tool_name: "bash", arguments: "{}", reason: "r",
  cacheable: false, directory_cacheable: false, file_cacheable: false, parent_dir_cacheable: false,
  binary_candidate: null, glob_candidate: null, meta: {},
} as any;

// As in the TUI: a turn ending abnormally closes the approval modal and clears the argument preview.
for (const end of [
  { kind: "turn_cancelled", message: "cancelled" },
  { kind: "error", message: "boom" },
  { kind: "turn_panicked", message: "panic" },
] as any[]) {
  test(`audit: ${end.kind} clears a pending approval for the dead turn`, () => {
    let s = liveReducer(emptyLive(), approval);
    s = liveReducer(s, end);
    expect(s.pendingApproval).toBeNull();
  });
  test(`audit: ${end.kind} clears a streaming tool-call preview`, () => {
    let s = liveReducer(emptyLive(), { kind: "tool_call_progress", id: "c1", name: "write_file", arguments_delta: "{\"pa" } as any);
    s = liveReducer(s, end);
    expect(s.toolCallProgress).toEqual({});
  });
}

// TUI keeps the partial reply (flush_pending_if_any) and logs the cancel message.
test("audit: turn_cancelled keeps the partially streamed reply and shows why", () => {
  let s = liveReducer(emptyLive(), { kind: "token", text: "Here is the partial answer" } as any);
  s = liveReducer(s, { kind: "turn_cancelled", message: "turn cancelled by user" } as any);
  const texts = s.finalized.map((i: any) => i.text ?? i.message);
  expect(texts).toContain("Here is the partial answer");
  expect(texts).toContain("turn cancelled by user");
});

// TUI caps the live tool stream at 5000 lines; the GUI holds every line until tool_result.
test("audit: live tool_progress is bounded like the TUI's 5000-line stream", () => {
  let s = emptyLive();
  const t0 = performance.now();
  for (let i = 0; i < 20000; i++) {
    s = liveReducer(s, { kind: "tool_progress", id: "c1", name: "bash", line: `   Compiling crate-${i} v0.1.0 (/repo/crates/crate-${i})`, is_stderr: false } as any);
  }
  const ms = performance.now() - t0;
  const kept = (s.toolProgress["c1"] ?? "").split("\n").length - 1;
  console.log(`20000 lines: ${ms.toFixed(0)} ms in reducer, ${kept} lines / ${(s.toolProgress["c1"] ?? "").length} chars held while the command runs`);
  expect(kept).toBeLessThanOrEqual(5000);
});

// TUI caps the argument preview at MAX_TOOL_CALL_PREVIEW_CHARS = 16_384.
test("audit: streaming tool-call argument preview is bounded like the TUI's 16 KiB", () => {
  let s = emptyLive();
  const chunk = "x".repeat(1024);
  for (let i = 0; i < 1024; i++) s = liveReducer(s, { kind: "tool_call_progress", id: "w", name: "write_file", arguments_delta: chunk } as any);
  console.log(`preview chars kept: ${s.toolCallProgress["w"].arguments.length}`);
  expect(s.toolCallProgress["w"].arguments.length).toBeLessThanOrEqual(16384);
});
