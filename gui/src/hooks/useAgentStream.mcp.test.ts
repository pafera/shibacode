import { liveReducer, emptyLive, internalReducer } from "./useAgentStream";

describe("liveReducer mcp_status events", () => {
  it("populates the mcpStatus map from a snapshot", () => {
    const s = liveReducer(emptyLive(), {
      kind: "mcp_status",
      servers: [
        { name: "fs", connected: true },
        { name: "gh", connected: false },
      ],
    });
    expect(s.mcpStatus).toEqual({ fs: true, gh: false });
  });

  it("replaces (does not merge) on a later snapshot", () => {
    let s = liveReducer(emptyLive(), {
      kind: "mcp_status",
      servers: [{ name: "fs", connected: true }],
    });
    s = liveReducer(s, {
      kind: "mcp_status",
      servers: [{ name: "gh", connected: true }],
    });
    // The authoritative second snapshot drops `fs` entirely.
    expect(s.mcpStatus).toEqual({ gh: true });
  });

  it("preserves mcpStatus across a transcript clear", () => {
    let s = liveReducer(emptyLive(), {
      kind: "mcp_status",
      servers: [{ name: "fs", connected: true }],
    });
    s = liveReducer(s, { kind: "system", text: "hi" });
    s = internalReducer(s, { kind: "__clear_transcript__" });
    expect(s.finalized).toHaveLength(0);
    expect(s.mcpStatus).toEqual({ fs: true });
  });
});
