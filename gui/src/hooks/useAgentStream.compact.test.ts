import { liveReducer, emptyLive } from "./useAgentStream";

// Manual `/compact` streams an internal summary as `token` events but never
// emits `turn_done`. The compaction lifecycle must therefore release the busy
// gate itself — otherwise `turnActive` stays stuck true, `busy` never clears,
// and every subsequent prompt is silently swallowed (the reported bug).
describe("liveReducer compaction lifecycle", () => {
  it("shows the status line and spins busy on start", () => {
    const s = liveReducer(emptyLive(), { kind: "compact_started", text: "compacting context…" });
    expect(s.finalized).toEqual([{ kind: "system", text: "compacting context…" }]);
    expect(s.turnActive).toBe(true);
  });

  it("discards the streamed summary and releases busy on done", () => {
    let s = liveReducer(emptyLive(), { kind: "compact_started", text: "compacting context…" });
    // The model streams the summary; these tokens are internal, not a real turn.
    s = liveReducer(s, { kind: "token", text: "Here is a summary of the conversation…" });
    expect(s.streaming).not.toBe("");
    expect(s.turnActive).toBe(true);

    s = liveReducer(s, { kind: "compact_done", text: "compacted 12 messages → summary (345 tokens)", in_turn: false });
    // Summary is dropped (never committed as an assistant message).
    expect(s.streaming).toBe("");
    expect(s.thinking).toBe("");
    expect(s.finalized.some((i) => i.kind === "message")).toBe(false);
    // The result line is shown.
    expect(s.finalized[s.finalized.length - 1]).toEqual({ kind: "system", text: "compacted 12 messages → summary (345 tokens)" });
    // And the busy gate is released so the next prompt isn't swallowed.
    expect(s.turnActive).toBe(false);
    expect(s.turnEndedTick).toBe(1);
  });

  it("flushes genuine in-flight reply text before the summary stream (mid-turn autocompact)", () => {
    // A real turn is streaming when an autocompact fires; its text must commit
    // as a message rather than being glued onto the summary.
    let s = liveReducer(emptyLive(), { kind: "token", text: "real reply so far" });
    s = liveReducer(s, { kind: "compact_started", text: "compacting context…" });
    expect(s.finalized).toEqual([
      { kind: "message", text: "real reply so far", reasoning: null },
      { kind: "system", text: "compacting context…" },
    ]);
    expect(s.streaming).toBe("");
  });

  it("leaves a turn running after its own compaction", () => {
    let s = liveReducer(emptyLive(), { kind: "token", text: "real reply so far" });
    s = liveReducer(s, { kind: "compact_started", text: "compacting context…" });
    s = liveReducer(s, { kind: "token", text: "summary" });
    s = liveReducer(s, { kind: "compact_done", text: "compacted", in_turn: true });
    expect(s.streaming).toBe("");
    expect(s.turnActive).toBe(true);
    expect(s.turnEndedTick).toBe(0);
  });
});
