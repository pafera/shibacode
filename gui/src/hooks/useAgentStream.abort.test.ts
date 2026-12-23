import { liveReducer, emptyLive } from "./useAgentStream";
import type { WireEvent } from "../types";

const started = () => liveReducer(emptyLive(), { kind: "subagent_started", subagent_id: 1, model: "m" });

// The block stays (a background subagent may outlive the turn) but its row stops, so its clock stops ticking.
for (const kind of ["error", "turn_panicked", "turn_cancelled"] as const) {
  test(`${kind} stops running subagent rows and keeps their blocks`, () => {
    const s = liveReducer(started(), { kind, message: "x" } as WireEvent);
    expect(s.subagentRows[1].status).not.toBe("running");
    expect(s.finalized.some((i) => i.kind === "subagent" && i.subagent_id === 1)).toBe(true);
  });
}

test("a background subagent's later output revives its row", () => {
  const s0 = liveReducer(started(), { kind: "error", message: "x" } as WireEvent);
  const s = liveReducer(s0, { kind: "subagent_token", subagent_id: 1, text: "a", token_estimate: 1 } as WireEvent);
  expect(s.subagentRows[1].status).toBe("running");
});
