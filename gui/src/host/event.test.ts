import { beforeEach, describe, expect, it } from "vitest";
import { installFakeSocket, latestSocket } from "./fake-socket";
import { Transport, setTransportForTest, resetTransport } from "./transport";
import { listen } from "./event";

describe("event", () => {
  beforeEach(() => {
    installFakeSocket();
    window.sessionStorage.clear();
    window.history.replaceState(null, "", "/");
    resetTransport();
  });

  it("delivers {event, id, payload} and unlistens", async () => {
    const t = new Transport("ws://127.0.0.1:1/ipc");
    setTransportForTest(t);
    t.open();
    const socket = latestSocket();
    socket.accept();
    const seen: unknown[] = [];
    const off = await listen<number>("agent_event", (e) => seen.push(e.payload));
    socket.deliver(JSON.stringify({ event: "agent_event", payload: 7 }));
    off();
    socket.deliver(JSON.stringify({ event: "agent_event", payload: 8 }));
    expect(seen).toEqual([7]);
  });

  it("gives each listener the envelope Tauri gives it", async () => {
    const t = new Transport("ws://127.0.0.1:1/ipc");
    setTransportForTest(t);
    t.open();
    const socket = latestSocket();
    socket.accept();
    const seen: unknown[] = [];
    await listen("pty_output", (e) => seen.push(e));
    socket.deliver(JSON.stringify({ event: "pty_output", payload: { session_id: 1, data: [] } }));
    expect(seen).toEqual([
      { event: "pty_output", id: expect.any(Number), payload: { session_id: 1, data: [] } },
    ]);
  });
});
