import { liveReducer, emptyLive } from "./useAgentStream";
type WireEvent = Parameters<typeof liveReducer>[1];

// A re-issued round trip must drop the abandoned attempt's text
// (as headless mode does).
describe("liveReducer round_reissued", () => {
  it("discards the abandoned attempt's partial text", () => {
    let s = liveReducer(emptyLive(), { kind: "token", text: "PARTIAL " });
    s = liveReducer(s, { kind: "round_reissued", cause: "stream stalled", attempt: 1, max: 2 } as unknown as WireEvent);
    s = liveReducer(s, { kind: "token", text: "FULL ANSWER" });
    s = liveReducer(s, { kind: "turn_done" } as unknown as WireEvent);
    const msgs = s.finalized.filter((i) => i.kind === "message");
    expect(msgs.map((m) => (m as { text: string }).text)).toEqual(["FULL ANSWER"]);
  });
});
