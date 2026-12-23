import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeSocket, installFakeSocket, latestSocket } from "./fake-socket";
import { Transport } from "./transport";

describe("transport", () => {
  beforeEach(() => {
    installFakeSocket();
    window.sessionStorage.clear();
    window.history.replaceState(null, "", "/");
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("queues a request issued before the socket opens and flushes it on open", async () => {
    const t = new Transport("ws://127.0.0.1:1/ipc");
    t.open();
    const socket = latestSocket();
    const answer = t.request("status_snapshot", {});
    expect(socket.sent).toHaveLength(0);
    socket.accept();
    // host:ready goes first, then the queued request.
    const sent = socket.sent.map((f) => JSON.parse(f));
    expect(sent.map((f) => f.cmd)).toEqual(["host:ready", "status_snapshot"]);
    const queued = sent.find((f) => f.cmd === "status_snapshot");
    socket.deliver(JSON.stringify({ id: queued.id, ok: { ok: true } }));
    await expect(answer).resolves.toEqual({ ok: true });
  });

  it("matches replies to requests by id, out of order", async () => {
    const t = new Transport("ws://127.0.0.1:1/ipc");
    t.open();
    const socket = latestSocket();
    socket.accept();
    const first = t.request("a", {});
    const second = t.request("b", {});
    const ids = socket.sent.map((f) => JSON.parse(f));
    const a = ids.find((f) => f.cmd === "a").id;
    const b = ids.find((f) => f.cmd === "b").id;
    socket.deliver(JSON.stringify({ id: b, ok: "second" }));
    socket.deliver(JSON.stringify({ id: a, ok: "first" }));
    await expect(first).resolves.toBe("first");
    await expect(second).resolves.toBe("second");
  });

  it("passes a rejection value through untouched", async () => {
    const t = new Transport("ws://127.0.0.1:1/ipc");
    t.open();
    const socket = latestSocket();
    socket.accept();
    const answer = t.request("save_sidebar_width", {});
    const id = socket.sent.map((f) => JSON.parse(f)).find((f) => f.cmd === "save_sidebar_width").id;
    socket.deliver(JSON.stringify({ id, err: { Internal: "disk full" } }));
    await expect(answer).rejects.toEqual({ Internal: "disk full" });
  });

  it("rejects a string rejection as that string", async () => {
    const t = new Transport("ws://127.0.0.1:1/ipc");
    t.open();
    const socket = latestSocket();
    socket.accept();
    const answer = t.request("open_session", {});
    const id = socket.sent.map((f) => JSON.parse(f)).find((f) => f.cmd === "open_session").id;
    socket.deliver(JSON.stringify({ id, err: "no such session" }));
    await expect(answer).rejects.toBe("no such session");
  });

  it("fans an event out to every handler and stops after unlisten", () => {
    const t = new Transport("ws://127.0.0.1:1/ipc");
    t.open();
    const socket = latestSocket();
    socket.accept();
    const seen: unknown[] = [];
    const offA = t.on("agent_event", (p) => seen.push(["a", p]));
    t.on("agent_event", (p) => seen.push(["b", p]));
    socket.deliver(JSON.stringify({ event: "agent_event", payload: 1 }));
    offA();
    socket.deliver(JSON.stringify({ event: "agent_event", payload: 2 }));
    expect(seen).toEqual([
      ["a", 1],
      ["b", 1],
      ["b", 2],
    ]);
  });

  it("announces a reconnect, but not the first connect", () => {
    vi.useFakeTimers();
    const seen = vi.fn();
    window.addEventListener("shibacode:reconnected", seen);
    const t = new Transport("ws://127.0.0.1:1/ipc");
    t.open();
    latestSocket().accept();
    expect(seen).not.toHaveBeenCalled();
    latestSocket().drop();
    vi.advanceTimersByTime(300);
    latestSocket().accept();
    expect(seen).toHaveBeenCalledTimes(1);
    window.removeEventListener("shibacode:reconnected", seen);
  });

  it("decodes a binary pty_output frame into the JSON event payload shape", () => {
    const t = new Transport("ws://127.0.0.1:1/ipc");
    t.open();
    const socket = latestSocket();
    socket.accept();
    const seen: unknown[] = [];
    t.on("pty_output", (p) => seen.push(p));
    const frame = new Uint8Array(12);
    frame[0] = 1;
    new DataView(frame.buffer).setBigInt64(1, 42n, false);
    frame.set([104, 105, 10], 9);
    socket.deliver(frame);
    expect(seen).toEqual([{ session_id: 42, data: [104, 105, 10] }]);
  });

  it("ignores a binary frame with the wrong tag or too short", () => {
    const t = new Transport("ws://127.0.0.1:1/ipc");
    t.open();
    const socket = latestSocket();
    socket.accept();
    const seen: unknown[] = [];
    t.on("pty_output", (p) => seen.push(p));
    socket.deliver(new Uint8Array([2, 0, 0, 0, 0, 0, 0, 0, 1]));
    socket.deliver(new Uint8Array([1, 2, 3]));
    expect(seen).toEqual([]);
  });

  it("rejects in-flight requests when the socket is lost, then reconnects", async () => {
    vi.useFakeTimers();
    const t = new Transport("ws://127.0.0.1:1/ipc");
    t.open();
    const socket = latestSocket();
    socket.accept();
    const answer = t.request("list_projects", {});
    socket.drop();
    await expect(answer).rejects.toBe("connection to the shibacode host was lost");
    expect(FakeSocket.instances).toHaveLength(1);
    vi.advanceTimersByTime(250);
    expect(FakeSocket.instances).toHaveLength(2);
  });

  it("backs off doubling to 5 s", () => {
    vi.useFakeTimers();
    const t = new Transport("ws://127.0.0.1:1/ipc");
    t.open();
    for (const delay of [250, 500, 1000, 2000, 4000, 5000, 5000]) {
      latestSocket().drop();
      const before = FakeSocket.instances.length;
      vi.advanceTimersByTime(delay - 1);
      expect(FakeSocket.instances).toHaveLength(before);
      vi.advanceTimersByTime(1);
      expect(FakeSocket.instances).toHaveLength(before + 1);
    }
  });
});
