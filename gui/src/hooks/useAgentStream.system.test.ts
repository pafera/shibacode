import { liveReducer, emptyLive } from "./useAgentStream";

describe("liveReducer system events", () => {
  it("appends a system finalized item", () => {
    const s = liveReducer(emptyLive(), { kind: "system", text: "compacted 3 messages" });
    expect(s.finalized).toHaveLength(1);
    expect(s.finalized[0]).toEqual({ kind: "system", text: "compacted 3 messages" });
  });

  it("does not disturb in-progress streaming text", () => {
    let s = liveReducer(emptyLive(), { kind: "token", text: "hello" });
    s = liveReducer(s, { kind: "system", text: "agent mode on" });
    expect(s.streaming).toBe("hello");
    expect(s.finalized).toHaveLength(1);
  });
});
