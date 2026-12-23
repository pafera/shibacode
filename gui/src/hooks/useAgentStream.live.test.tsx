import { vi } from "vitest";

// Model Tauri's event subscription faithfully: the handler only goes live AFTER
// the `listen()` promise resolves (a microtask), mirroring the real IPC
// round-trip. Events emitted before that are dropped — the exact window the
// first-turn race used to live in.
let liveHandler: ((e: { payload: Record<string, unknown> }) => void) | null = null;
const unlisten = vi.fn();
vi.mock("@tauri-apps/api/event", () => ({
  listen: (_name: string, cb: (e: { payload: Record<string, unknown> }) => void) =>
    Promise.resolve().then(() => {
      liveHandler = cb;
      return unlisten;
    }),
}));

import { render, act } from "@testing-library/react";
import { useAgentStream, type LiveStateWithActions } from "./useAgentStream";

function emit(payload: Record<string, unknown>) {
  liveHandler?.({ payload });
}

let api: LiveStateWithActions | null = null;
function Harness({ sessionId }: { sessionId: string | null }) {
  api = useAgentStream(sessionId);
  return null;
}

beforeEach(() => {
  liveHandler = null;
  api = null;
  unlisten.mockReset();
});

test("the listener is live before any session is bound", async () => {
  render(<Harness sessionId={null} />);
  // The subscription is mounted once on mount, independent of sessionId, so it
  // resolves while the pane is still showing a resumed (not-yet-driven)
  // transcript — well before the first interaction opens a live session.
  await act(async () => {
    await Promise.resolve();
  });
  expect(liveHandler).toBeTruthy();
});

test("a synchronously bound session captures its first turn's events", async () => {
  render(<Harness sessionId={null} />);
  await act(async () => {
    await Promise.resolve();
  });

  // Lazy open: bindSession retargets the filter synchronously, and the backend
  // immediately emits the first turn — including the terminal event — BEFORE the
  // declarative `sessionId` prop has a chance to settle. Pre-fix these were
  // dropped (no subscription for "S" yet), hanging the turn with a blank
  // transcript and a stuck busy flag.
  act(() => {
    api!.bindSession("S");
    emit({ session_id: "S", kind: "token", text: "hi" });
    emit({ session_id: "S", kind: "turn_done" });
  });

  expect(api!.streaming).toBe(""); // turn_done flushed the streamed text
  expect(api!.turnEndedTick).toBe(1); // terminal event received → busy clears
  const last = api!.finalized[api!.finalized.length - 1];
  expect(last && last.kind === "message" ? last.text : null).toBe("hi");
});

test("a prompt echoed right after bindSession survives the sessionId commit", async () => {
  // Mirrors the lazy-open send path: bindSession + echoUser fire synchronously
  // while the `sessionId` prop is still null, THEN the prop settles to the new
  // id (setSessionId committing). The guarded `[sessionId]` effect must NOT
  // reset on that settle — otherwise the echoed prompt is wiped before its turn
  // streams in.
  const { rerender } = render(<Harness sessionId={null} />);
  await act(async () => {
    await Promise.resolve();
  });

  act(() => {
    api!.bindSession("S");
    api!.echoUser("hello there", []);
  });
  // The prop catches up to what bindSession already set the ref to.
  act(() => {
    rerender(<Harness sessionId="S" />);
  });

  const items = api!.finalized;
  expect(items).toHaveLength(1);
  expect(items[0].kind === "user" ? items[0].text : null).toBe("hello there");

  // And the turn that follows appends after the echoed prompt.
  act(() => {
    emit({ session_id: "S", kind: "token", text: "hi" });
    emit({ session_id: "S", kind: "turn_done" });
  });
  expect(api!.finalized.map((i) => i.kind)).toEqual(["user", "message"]);
});

test("events for a different session are ignored", async () => {
  render(<Harness sessionId={null} />);
  await act(async () => {
    await Promise.resolve();
  });
  act(() => {
    api!.bindSession("S");
    emit({ session_id: "OTHER", kind: "token", text: "x" });
  });
  expect(api!.streaming).toBe("");
  expect(api!.turnEndedTick).toBe(0);
});
