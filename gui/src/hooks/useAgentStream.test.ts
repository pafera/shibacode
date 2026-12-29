import { liveReducer, emptyLive, internalReducer, type InternalAction } from "./useAgentStream";
import type { WireEvent } from "../types";

test("tokens accumulate then turn_done finalizes", () => {
  let s = emptyLive();
  s = liveReducer(s, { kind: "token", text: "he" });
  s = liveReducer(s, { kind: "token", text: "llo" });
  expect(s.streaming).toBe("hello");
  s = liveReducer(s, { kind: "turn_done" });
  expect(s.streaming).toBe("");
  const last = s.finalized[s.finalized.length - 1];
  expect(last && last.kind === "message" ? last.text : null).toBe("hello");
});

test("background_work_ready carries the peer report count", () => {
  const s = liveReducer(emptyLive(), { kind: "background_work_ready", jobs: 1, subagents: 0, reports: 2 });
  expect(s.wakeOffer).toEqual({ jobs: 1, subagents: 0, reports: 2 });
});

test("turn_cancelled increments turnEndedTick", () => {
  const s = liveReducer(emptyLive(), { kind: "turn_cancelled", message: "x" });
  expect(s.turnEndedTick).toBe(1);
});

test("turn_done increments turnEndedTick", () => {
  const s = liveReducer(emptyLive(), { kind: "turn_done" });
  expect(s.turnEndedTick).toBe(1);
});

test("error clears a dangling thinking bubble", () => {
  let s = emptyLive();
  // Mid-reasoning: thinking has accumulated but no reply text yet.
  s = liveReducer(s, { kind: "thinking", text: "let me think..." });
  expect(s.thinking).toBe("let me think...");
  // A provider error mid-turn must clear thinking (like turn_cancelled does),
  // so the streaming block (rendered on `streaming || thinking`) doesn't leave
  // a stale "thinking" bubble.
  s = liveReducer(s, { kind: "error", message: "boom" });
  expect(s.thinking).toBe("");
  expect(s.streaming).toBe("");
  // The error is still recorded in the transcript.
  const last = s.finalized[s.finalized.length - 1];
  expect(last && last.kind === "error" ? last.message : null).toBe("boom");
});

test("turnActive goes true on streaming activity and false on terminal events", () => {
  expect(emptyLive().turnActive).toBe(false);
  // A token (e.g. from a backend-injected goal turn) marks the turn active.
  let s = liveReducer(emptyLive(), { kind: "token", text: "hi" });
  expect(s.turnActive).toBe(true);
  // turn_done clears it.
  s = liveReducer(s, { kind: "turn_done" });
  expect(s.turnActive).toBe(false);
  // A tool_call also marks active; an error clears it.
  s = liveReducer(s, { kind: "tool_call", id: "t", name: "bash", arguments: "{}" });
  expect(s.turnActive).toBe(true);
  s = liveReducer(s, { kind: "error", message: "boom" });
  expect(s.turnActive).toBe(false);
});

test("__clear_approval__ clears pendingApproval without touching other state", () => {
  let s = emptyLive();
  s = liveReducer(s, { kind: "token", text: "hi" });
  s = liveReducer(s, { kind: "tool_approval_requested", tool_name: "bash", arguments: '{"cmd":"rm -rf /"}', reason: "needs approval", subagent_id: null, cacheable: true, directory_cacheable: true, file_cacheable: false, parent_dir_cacheable: false, binary_candidate: null, glob_candidate: null, meta: { destructive: true, editable_field: "command", prose_field: null, hidden_fields: [], hunk_selectable: false } });
  expect(s.pendingApproval).not.toBeNull();
  expect(s.streaming).toBe("hi");
  s = internalReducer(s, { kind: "__clear_approval__" } as InternalAction);
  expect(s.pendingApproval).toBeNull();
  expect(s.streaming).toBe("hi");
});

test("__clear_approval__ with a request id clears only that request", () => {
  const req = (request_id: string) => ({ kind: "tool_approval_requested" as const, request_id, tool_name: "bash", arguments: "{}", reason: "r", subagent_id: null, cacheable: false, directory_cacheable: false, file_cacheable: false, parent_dir_cacheable: false, binary_candidate: null, glob_candidate: null, meta: { destructive: false, editable_field: null, prose_field: null, hidden_fields: [], hunk_selectable: false } });
  let s = liveReducer(emptyLive(), req("appr-1-2"));
  expect(s.pendingApproval?.request_id).toBe("appr-1-2");
  // The answer to an older request lands after the new one is up: it stays.
  s = internalReducer(s, { kind: "__clear_approval__", requestId: "appr-1-1" } as InternalAction);
  expect(s.pendingApproval?.request_id).toBe("appr-1-2");
  s = internalReducer(s, { kind: "__clear_approval__", requestId: "appr-1-2" } as InternalAction);
  expect(s.pendingApproval).toBeNull();
});

test("tool_approval_expired closes only the prompt it names", () => {
  let s = liveReducer(emptyLive(), { kind: "tool_approval_requested", request_id: "appr-1-2", tool_name: "bash", arguments: "{}", reason: "r", subagent_id: null, cacheable: false, directory_cacheable: false, file_cacheable: false, parent_dir_cacheable: false, binary_candidate: null, glob_candidate: null, meta: { destructive: false, editable_field: null, prose_field: null, hidden_fields: [], hunk_selectable: false } });
  s = liveReducer(s, { kind: "tool_approval_expired", request_id: "appr-1-1" });
  expect(s.pendingApproval?.request_id).toBe("appr-1-2");
  s = liveReducer(s, { kind: "tool_approval_expired", request_id: "appr-1-2" });
  expect(s.pendingApproval).toBeNull();
});

test("__clear_transcript__ drops streamed + finalized items but keeps ticks", () => {
  let s = emptyLive();
  s = liveReducer(s, { kind: "token", text: "partial" });
  s = liveReducer(s, { kind: "tool_call", id: "tc1", name: "bash", arguments: "{}" });
  s = liveReducer(s, { kind: "turn_done" });
  s = liveReducer(s, { kind: "system", text: "switched to branch 'alt'" });
  expect(s.finalized.length).toBeGreaterThan(0);
  expect(s.turnEndedTick).toBe(1);

  s = internalReducer(s, { kind: "__clear_transcript__" } as InternalAction);
  expect(s.finalized).toHaveLength(0);
  expect(s.streaming).toBe("");
  expect(s.thinking).toBe("");
  // Tick counters survive — only the transcript is cleared.
  expect(s.turnEndedTick).toBe(1);
});

test("usage events set lastUsage and accumulate session totals", () => {
  let s = emptyLive();
  expect(s.lastUsage).toBeNull();
  expect(s.sessionRequestCount).toBe(0);

  s = liveReducer(s, { kind: "usage", prompt_tokens: 100, completion_tokens: 20, total_tokens: 120, cached_prompt_tokens: 0, estimated: false });
  expect(s.lastUsage).toEqual({ prompt: 100, completion: 20, total: 120, estimated: false });
  expect(s.sessionTotalTokens).toBe(120);
  expect(s.sessionRequestCount).toBe(1);

  s = liveReducer(s, { kind: "usage", prompt_tokens: 50, completion_tokens: 10, total_tokens: 60, cached_prompt_tokens: 0, estimated: false });
  // lastUsage is the latest turn; session totals accumulate.
  expect(s.lastUsage).toEqual({ prompt: 50, completion: 10, total: 60, estimated: false });
  expect(s.sessionPromptTokens).toBe(150);
  expect(s.sessionCompletionTokens).toBe(30);
  expect(s.sessionTotalTokens).toBe(180);
  expect(s.sessionRequestCount).toBe(2);
});

test("session cached-prompt tokens accumulate and are clamped to the prompt total", () => {
  // The status bar prices these at DeepSeek's cache-hit rate, so they have to
  // track the prompt total they are a subset of — never exceed it.
  let s = emptyLive();
  s = liveReducer(s, { kind: "usage", prompt_tokens: 100, completion_tokens: 20, total_tokens: 120, cached_prompt_tokens: 64, estimated: false });
  expect(s.sessionCachedPromptTokens).toBe(64);

  s = liveReducer(s, { kind: "usage", prompt_tokens: 50, completion_tokens: 10, total_tokens: 60, cached_prompt_tokens: 50, estimated: false });
  expect(s.sessionCachedPromptTokens).toBe(114);
  expect(s.sessionCachedPromptTokens).toBeLessThanOrEqual(s.sessionPromptTokens);

  // A provider reporting more hits than prompt tokens must not inflate the
  // discount past 100% of the prompt.
  s = liveReducer(s, { kind: "usage", prompt_tokens: 10, completion_tokens: 1, total_tokens: 11, cached_prompt_tokens: 9999, estimated: false });
  expect(s.sessionCachedPromptTokens).toBe(124);
});

test("__clear_transcript__ preserves session token totals; __reset__ zeroes them", () => {
  let s = emptyLive();
  s = liveReducer(s, { kind: "usage", prompt_tokens: 100, completion_tokens: 20, total_tokens: 120, cached_prompt_tokens: 0, estimated: false });

  // A branch switch clears the transcript but keeps the session's token totals.
  s = internalReducer(s, { kind: "__clear_transcript__" } as InternalAction);
  expect(s.sessionTotalTokens).toBe(120);
  expect(s.sessionRequestCount).toBe(1);
  expect(s.lastUsage).toEqual({ prompt: 100, completion: 20, total: 120, estimated: false });

  // A session change (reset) zeroes everything.
  s = internalReducer(s, { kind: "__reset__" } as InternalAction);
  expect(s.sessionTotalTokens).toBe(0);
  expect(s.sessionRequestCount).toBe(0);
  expect(s.lastUsage).toBeNull();
});

test("__echo_user__ appends a user item and stays correctly ordered across turns", () => {
  let s = emptyLive();
  // Turn 1: echo the prompt, then the assistant replies.
  s = internalReducer(s, { kind: "__echo_user__", text: "first", images: [] } as InternalAction);
  s = liveReducer(s, { kind: "token", text: "reply one" });
  s = liveReducer(s, { kind: "turn_done" });
  // Turn 2: echo the next prompt — it must land AFTER turn 1's reply, not before.
  s = internalReducer(s, { kind: "__echo_user__", text: "second", images: ["data:image/png;base64,AAA"] } as InternalAction);

  expect(s.finalized.map((i) => i.kind)).toEqual(["user", "message", "user"]);
  expect(s.finalized[0].kind === "user" && s.finalized[0].text).toBe("first");
  expect(s.finalized[1].kind === "message" && s.finalized[1].text).toBe("reply one");
  const last = s.finalized[2];
  expect(last.kind === "user" && last.text).toBe("second");
  expect(last.kind === "user" && last.images).toEqual(["data:image/png;base64,AAA"]);
});

test("user_echo appends a user item, ordered after the prior turn's reply", () => {
  let s = emptyLive();
  // Goal/hands-free injected turn 1: echo arrives via the wire, then the reply.
  s = liveReducer(s, { kind: "user_echo", text: "ship it" });
  s = liveReducer(s, { kind: "token", text: "on it" });
  s = liveReducer(s, { kind: "turn_done" });
  // A continuation prompt for turn 2 must land AFTER turn 1's reply.
  s = liveReducer(s, { kind: "user_echo", text: "now the docs" });

  expect(s.finalized.map((i) => i.kind)).toEqual(["user", "message", "user"]);
  expect(s.finalized[0].kind === "user" && s.finalized[0].text).toBe("ship it");
  expect(s.finalized[1].kind === "message" && s.finalized[1].text).toBe("on it");
  expect(s.finalized[2].kind === "user" && s.finalized[2].text).toBe("now the docs");
});

test("user_echo flushes still-streaming assistant text before the user bubble", () => {
  let s = emptyLive();
  // A continuation arrives while the previous turn's text is still pending
  // (no turn_done yet) — the streamed text must commit ahead of the new prompt.
  s = liveReducer(s, { kind: "token", text: "partial reply" });
  s = liveReducer(s, { kind: "user_echo", text: "next step" });

  expect(s.streaming).toBe("");
  expect(s.finalized.map((i) => i.kind)).toEqual(["message", "user"]);
  expect(s.finalized[0].kind === "message" && s.finalized[0].text).toBe("partial reply");
});

test("tool_call mid-stream flushes pending streaming before appending tool_call", () => {
  let s = emptyLive();
  s = liveReducer(s, { kind: "token", text: "thinking..." });
  s = liveReducer(s, {
    kind: "tool_call",
    id: "tc1",
    name: "bash",
    arguments: '{"cmd":"ls"}',
  });
  // finalized[0] should be the flushed message, finalized[1] the tool_call
  expect(s.finalized).toHaveLength(2);
  expect(s.finalized[0].kind).toBe("message");
  if (s.finalized[0].kind === "message") {
    expect(s.finalized[0].text).toBe("thinking...");
  }
  expect(s.finalized[1].kind).toBe("tool_call");
  if (s.finalized[1].kind === "tool_call") {
    expect(s.finalized[1].name).toBe("bash");
  }
  // streaming should be cleared
  expect(s.streaming).toBe("");
});

test("subagent_token appends to the accumulator text", () => {
  let s = emptyLive();
  s = liveReducer(s, { kind: "subagent_token", subagent_id: 1, text: "hello ", token_estimate: 0 });
  expect(s.subagentOutputs[1].text).toBe("hello ");
  s = liveReducer(s, { kind: "subagent_token", subagent_id: 1, text: "world", token_estimate: 0 });
  expect(s.subagentOutputs[1].text).toBe("hello world");
  // A background subagent streams after the turn ended: it must not mark the tab busy (blocks the wake offer).
  expect(s.turnActive).toBe(false);
});

test("subagent_tool_call appends a formatted line", () => {
  const s = liveReducer(emptyLive(), {
    kind: "subagent_tool_call",
    subagent_id: 2,
    name: "read_file",
    arguments: '{"path":"x"}',
  });
  expect(s.subagentOutputs[2].text).toContain("⎿ read_file");
  expect(s.subagentOutputs[2].text).toContain("path=x");
});

test("subagent_error appends error prefix", () => {
  const s = liveReducer(emptyLive(), {
    kind: "subagent_error",
    subagent_id: 3,
    message: "permission denied",
  });
  expect(s.subagentOutputs[3].text).toContain("error: permission denied");
});

test("subagent_tool_result appends ok/error with first line summary", () => {
  let s = liveReducer(emptyLive(), {
    kind: "subagent_tool_result",
    subagent_id: 4,
    name: "bash",
    ok: true,
    output: "success\nline2",
  });
  expect(s.subagentOutputs[4].text).toContain("(ok)");
  expect(s.subagentOutputs[4].text).toContain("success");

  s = liveReducer(s, {
    kind: "subagent_tool_result",
    subagent_id: 4,
    name: "bash",
    ok: false,
    output: "failed",
  });
  expect(s.subagentOutputs[4].text).toContain("(error)");
  expect(s.subagentOutputs[4].text).toContain("failed");
});

test("subagent events accumulate across different subagent_ids", () => {
  let s = emptyLive();
  s = liveReducer(s, { kind: "subagent_token", subagent_id: 1, text: "a", token_estimate: 0 });
  s = liveReducer(s, { kind: "subagent_token", subagent_id: 2, text: "b", token_estimate: 0 });
  expect(s.subagentOutputs[1].text).toBe("a");
  expect(s.subagentOutputs[2].text).toBe("b");
});

test("__clear_transcript__ clears subagentOutputs", () => {
  let s = emptyLive();
  s = liveReducer(s, { kind: "subagent_token", subagent_id: 1, text: "hello", token_estimate: 0 });
  expect(s.subagentOutputs[1].text).toBe("hello");
  s = internalReducer(s, { kind: "__clear_transcript__" } as InternalAction);
  expect(s.subagentOutputs).toEqual({});
});

test("a finished subagent collapses to a summary in place, keeping its run time", () => {
  // The block used to be *removed* on `subagent_done`, so a finished subagent
  // left no trace in the GUI transcript at all — no run time, no tool count,
  // no token split — while the TUI has printed all three since it shipped.
  let s = emptyLive();
  s = liveReducer(s, { kind: "subagent_started", subagent_id: 7, model: "glm" });
  const live = s.finalized.find((i) => i.kind === "subagent");
  expect(live && live.kind === "subagent" ? live.started_at : 0).toBeGreaterThan(0);

  s = liveReducer(s, {
    kind: "subagent_done",
    subagent_id: 7,
    prompt_tokens: 1200,
    completion_tokens: 340,
    tool_call_count: 5,
    elapsed_ms: 91_000,
  });
  expect(s.finalized.some((i) => i.kind === "subagent")).toBe(false);
  const summary = s.finalized.find((i) => i.kind === "subagent_summary");
  expect(summary).toBeTruthy();
  if (summary?.kind !== "subagent_summary") throw new Error("unreachable");
  expect(summary.elapsed_ms).toBe(91_000);
  expect(summary.tool_call_count).toBe(5);
  expect(summary.prompt_tokens).toBe(1200);
  expect(summary.completion_tokens).toBe(340);
  expect(summary.model).toBe("glm");
  // The live accumulators are still released — the summary is a fixed record,
  // not a live buffer.
  expect(s.subagentOutputs[7]).toBeUndefined();
  expect(s.subagentTps[7]).toBeUndefined();
});

test("a subagent_done for an unknown id leaves the transcript alone", () => {
  // Events can arrive after a transcript clear or across a session rebind.
  let s = emptyLive();
  s = liveReducer(s, { kind: "subagent_started", subagent_id: 1, model: "m" });
  const before = s.finalized.length;
  s = liveReducer(s, {
    kind: "subagent_done",
    subagent_id: 99,
    prompt_tokens: 0,
    completion_tokens: 0,
    tool_call_count: 0,
    elapsed_ms: 0,
  });
  expect(s.finalized.length).toBe(before);
  expect(s.finalized.some((i) => i.kind === "subagent" && i.subagent_id === 1)).toBe(true);
});

/** A `turn_complete` payload with only the receipt's fields set. */
function turnComplete(over: Record<string, unknown> = {}) {
  return {
    kind: "turn_complete",
    index: 0,
    prompt: "hi",
    elapsed_ms: 83_000,
    tool_call_count: 2,
    prompt_tokens: 4_000,
    billed_prompt_tokens: 46_200,
    billed_cache_hit_tokens: 37_884,
    completion_tokens: 1_200,
    prompt_cache_hit_tokens: 3_000,
    reasoning_tokens: null,
    started_at: "2026-01-01T00:00:00Z",
    llm_wait_ms: 0,
    tool_exec_ms: 0,
    subagent_wait_ms: 0,
    subagent_prompt_tokens: 0,
    subagent_cached_prompt_tokens: 0,
    subagent_completion_tokens: 0,
    approval_wait_ms: 0,
    round_trip_count: 3,
    stale_bytes_reclaimed: 0,
    cross_turn_cache_hits: 0,
    cross_turn_bytes_saved: 0,
    compaction_count: 0,
    compaction_tokens_saved: 0,
    provider_cache_collapse_tokens: 0,
    provider_cache_collapses: 0,
    retry_count: 0,
    model: "m",
    server_url: "https://api.deepseek.com",
    cost_cents: 0,
    cost_millicents: 412,
    edit_tolerant_recoveries: 0,
    json_repairs_applied: 0,
    tool_timeouts: 0,
    tool_errors: 0,
    no_progress_round_trips: 0,
    context_peak_tokens: 0,
    turn_end_reason: null,
    ...over,
  } as WireEvent;
}

test("the turn receipt lands under the reply, not above it", () => {
  // `turn_complete` arrives while the reply is still in `streaming` — appending
  // the footer there would file it before the answer it prices.
  let s = emptyLive();
  s = liveReducer(s, { kind: "token", text: "done" });
  s = liveReducer(s, turnComplete());
  expect(s.finalized.some((i) => i.kind === "turn_summary")).toBe(false);

  s = liveReducer(s, { kind: "turn_done" });
  const kinds = s.finalized.map((i) => i.kind);
  expect(kinds).toEqual(["message", "turn_summary"]);
  const receipt = s.finalized[1];
  if (receipt.kind !== "turn_summary") throw new Error("unreachable");
  // Billed tokens, not the last round-trip's — they have to explain the price.
  expect(receipt.text).toBe("1:23 · 46k in (82% cached) / 1.2k out · $0.0041");
  expect(s.pendingTurnSummary).toBeNull();
});

test("a turn that fails after completing leaves no receipt", () => {
  let s = emptyLive();
  s = liveReducer(s, turnComplete());
  s = liveReducer(s, { kind: "error", message: "boom" });
  expect(s.pendingTurnSummary).toBeNull();
  s = liveReducer(s, { kind: "turn_done" });
  expect(s.finalized.some((i) => i.kind === "turn_summary")).toBe(false);
});

describe("subagent panel rows", () => {
  const spawn = (prompt: string): WireEvent =>
    ({ kind: "tool_call", id: "c" + prompt, name: "spawn_subagent", arguments: JSON.stringify({ prompt }) } as WireEvent);

  test("start pops the spawn prompt FIFO; done freezes stats and keeps a tail", () => {
    let s = emptyLive();
    s = liveReducer(s, spawn("task A"));
    s = liveReducer(s, spawn("task B"));
    s = liveReducer(s, { kind: "subagent_started", subagent_id: 1, model: "m" });
    s = liveReducer(s, { kind: "subagent_started", subagent_id: 2, model: "m" });
    expect(s.subagentRows[1].task).toBe("task A");
    expect(s.subagentRows[2].task).toBe("task B");
    s = liveReducer(s, { kind: "subagent_tool_call", subagent_id: 1, name: "grep", arguments: '{"pattern":"x"}' });
    expect(s.subagentRows[1]).toMatchObject({ toolCalls: 1, action: "grep(pattern=x)" });
    s = liveReducer(s, { kind: "subagent_token", subagent_id: 1, text: "line1\nline2", token_estimate: 3 });
    s = liveReducer(s, { kind: "subagent_token_count", subagent_id: 1, prompt: 700, completion: 20, cost_millicents: 9000 });
    expect(s.subagentRows[1]).toMatchObject({ promptTokens: 700, completionTokens: 20, costMillicents: 9000 });
    s = liveReducer(s, { kind: "subagent_done", subagent_id: 1, prompt_tokens: 10, completion_tokens: 4, tool_call_count: 1, elapsed_ms: 1234, cost_millicents: 12000 });
    expect(s.subagentRows[1]).toMatchObject({ status: "done", elapsedMs: 1234, promptTokens: 10, costMillicents: 12000 });
    expect(s.subagentRows[1].tail.length).toBeGreaterThan(0);
    expect(s.subagentRows[2].status).toBe("running");
  });

  test("a subagent's own transcript accumulates prose, thinking, tool calls and results in order", () => {
    let s = emptyLive();
    s = liveReducer(s, { kind: "subagent_started", subagent_id: 1, model: "m" });
    expect(s.subagentItems[1]).toEqual([]);
    s = liveReducer(s, { kind: "subagent_thinking", subagent_id: 1, text: "hmm" });
    s = liveReducer(s, { kind: "subagent_token", subagent_id: 1, text: "Hel", token_estimate: 1 });
    s = liveReducer(s, { kind: "subagent_token", subagent_id: 1, text: "lo", token_estimate: 1 });
    s = liveReducer(s, { kind: "subagent_tool_call", subagent_id: 1, name: "grep", arguments: '{"pattern":"x"}' });
    s = liveReducer(s, { kind: "subagent_tool_result", subagent_id: 1, name: "grep", ok: true, output: "3 matches\nmore" });
    s = liveReducer(s, { kind: "subagent_error", subagent_id: 1, message: "boom" });
    expect(s.subagentItems[1]).toEqual([
      { kind: "message", text: "Hello", reasoning: "hmm" },
      { kind: "tool_call", name: "grep", arguments: '{"pattern":"x"}' },
      { kind: "tool_result", name: "grep", ok: true, output: "3 matches\nmore" },
      { kind: "error", message: "boom" },
    ]);
  });

  test("a new batch drops finished subagents' transcripts too", () => {
    let s = emptyLive();
    s = liveReducer(s, { kind: "subagent_started", subagent_id: 1, model: "m" });
    s = liveReducer(s, { kind: "subagent_token", subagent_id: 1, text: "old", token_estimate: 1 });
    s = liveReducer(s, { kind: "subagent_done", subagent_id: 1, prompt_tokens: 1, completion_tokens: 1, tool_call_count: 0, elapsed_ms: 1 });
    s = liveReducer(s, { kind: "subagent_started", subagent_id: 2, model: "m" });
    expect(s.subagentItems[1]).toBeUndefined();
    expect(s.subagentItems[2]).toEqual([]);
  });

  test("__clear_transcript__ clears subagent transcripts", () => {
    let s = emptyLive();
    s = liveReducer(s, { kind: "subagent_started", subagent_id: 1, model: "m" });
    s = liveReducer(s, { kind: "subagent_token", subagent_id: 1, text: "x", token_estimate: 1 });
    s = internalReducer(s, { kind: "__clear_transcript__" } as InternalAction);
    expect(s.subagentItems).toEqual({});
  });

  test("a new batch drops finished rows; a mid-batch start keeps them", () => {
    let s = emptyLive();
    s = liveReducer(s, { kind: "subagent_started", subagent_id: 1, model: "m" });
    s = liveReducer(s, { kind: "subagent_done", subagent_id: 1, prompt_tokens: 0, completion_tokens: 0, tool_call_count: 0, elapsed_ms: 1 });
    s = liveReducer(s, { kind: "subagent_started", subagent_id: 2, model: "m" });
    expect(Object.keys(s.subagentRows)).toEqual(["2"]);
    s = liveReducer(s, { kind: "subagent_started", subagent_id: 3, model: "m" });
    expect(Object.keys(s.subagentRows).sort()).toEqual(["2", "3"]);
  });

  test("turn_cancelled stops running rows; later activity revives them", () => {
    let s = emptyLive();
    s = liveReducer(s, { kind: "subagent_started", subagent_id: 1, model: "m" });
    s = liveReducer(s, { kind: "turn_cancelled", message: "x" });
    expect(s.subagentRows[1].status).toBe("stopped");
    s = liveReducer(s, { kind: "subagent_thinking", subagent_id: 1, text: "abcdefgh" });
    expect(s.subagentRows[1]).toMatchObject({ status: "running", elapsedMs: null, reasoningTokens: 2 });
  });

  test("duplicate subagent_started does not pop a second prompt", () => {
    let s = emptyLive();
    s = liveReducer(s, spawn("A"));
    s = liveReducer(s, spawn("B"));
    s = liveReducer(s, { kind: "subagent_started", subagent_id: 1, model: "m" });
    s = liveReducer(s, { kind: "subagent_started", subagent_id: 1, model: "m" });
    expect(s.pendingSpawnPrompts).toEqual(["B"]);
  });

  test("__clear_transcript__ clears panel rows", () => {
    let s = liveReducer(emptyLive(), { kind: "subagent_started", subagent_id: 1, model: "m" });
    s = internalReducer(s, { kind: "__clear_transcript__" } as InternalAction);
    expect(s.subagentRows).toEqual({});
  });
});
