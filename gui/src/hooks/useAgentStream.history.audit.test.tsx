import { vi } from "vitest";

// getTurnHistory resolves out of order: A's slow response lands after the pane rebound to B.
const pending: Record<string, (v: unknown) => void> = {};
vi.mock("../bridge/commands", () => ({
  getTurnHistory: (sid: string) => new Promise((res) => { pending[sid] = res; }),
  attachSession: () => Promise.resolve(null),
  recordTurnComplete: () => Promise.resolve(),
  sandboxState: () => new Promise(() => {}),
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: () => Promise.resolve(() => {}) }));

import { render, act } from "@testing-library/react";
import { useAgentStream, type LiveStateWithActions } from "./useAgentStream";

let api: LiveStateWithActions | null = null;
function Harness() { api = useAgentStream(null); return null; }

const turn = (n: number) => ({ index: 0, elapsed_ms: n, prompt_tokens: n, completion_tokens: 0 }) as any;

test("audit: a late turn-history response for session A never lands in session B", async () => {
  render(<Harness />);
  act(() => { api!.bindSession("A"); });
  act(() => { api!.bindSession("B"); });
  await act(async () => { pending["B"]([turn(2)]); await Promise.resolve(); });
  await act(async () => { pending["A"]([turn(1), turn(1), turn(1)]); await Promise.resolve(); });
  // B is the bound session; A's three turns must not overwrite it.
  expect(api!.turnHistory.map((t) => t.elapsed_ms)).toEqual([2]);
});
