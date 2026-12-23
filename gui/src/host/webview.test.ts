import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installFakeSocket, latestSocket } from "./fake-socket";
import { Transport, resetTransport, setTransportForTest } from "./transport";
import { getCurrentWebview, type DragDropEvent } from "./webview";

// jsdom has no DragEvent and no DataTransfer, so a drop is a plain Event that
// carries the files (and the `types` a real DataTransfer reports) the browser
// would have put on it.
function drop(files: File[], types?: string[]): Event {
  const event = new Event("drop");
  const reported = types ?? (files.length > 0 ? ["Files"] : []);
  Object.defineProperty(event, "dataTransfer", { value: { files, types: reported } });
  return event;
}

/** A drag event of `type` carrying the given DataTransfer types. */
function drag(type: string, types: string[]): Event {
  const event = new Event(type);
  Object.defineProperty(event, "dataTransfer", { value: { files: [], types } });
  return event;
}

/** Let the host:ready reply's promise chain settle before the drop is made. */
function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe("webview drag-drop", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let off: (() => void) | null = null;

  beforeEach(() => {
    installFakeSocket();
    window.sessionStorage.clear();
    window.history.replaceState(null, "", "/");
    fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ path: "/tmp/upload/one.png" }),
    }));
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    off?.();
    off = null;
    resetTransport();
    vi.unstubAllGlobals();
  });

  /** Open a transport, answer its `host:ready` with `reply`, and listen for drops. */
  async function listening(reply: unknown): Promise<{ socket: ReturnType<typeof latestSocket>; drops: DragDropEvent[] }> {
    const t = new Transport("ws://127.0.0.1:1/ipc");
    t.open();
    const socket = latestSocket();
    socket.accept();
    setTransportForTest(t);
    const drops: DragDropEvent[] = [];
    off = await getCurrentWebview().onDragDropEvent((e) => drops.push(e.payload));
    const ready = socket.sent.map((f) => JSON.parse(f)).find((f) => f.cmd === "host:ready");
    expect(ready).toBeDefined();
    socket.deliver(JSON.stringify({ id: ready.id, ok: reply }));
    await settle();
    return { socket, drops };
  }

  it("waits for the helper's paths when the host:ready reply says a native window is in front", async () => {
    const { socket, drops } = await listening({ native: true });
    window.dispatchEvent(drop([new File(["x"], "one.png", { type: "image/png" })]));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(drops).toEqual([]);
    socket.deliver(JSON.stringify({ event: "host:drag-drop", payload: { paths: ["/real/one.png"] } }));
    expect(drops).toEqual([{ type: "drop", paths: ["/real/one.png"], position: { x: 0, y: 0 } }]);
  });

  it("uploads the dropped bytes when the host:ready reply says there is no native window", async () => {
    const { drops } = await listening({ native: false });
    window.dispatchEvent(drop([new File(["x"], "one.png", { type: "image/png" })]));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("/upload");
    await vi.waitFor(() => expect(drops).toHaveLength(1));
    expect(drops[0]).toMatchObject({ type: "drop", paths: ["/tmp/upload/one.png"] });
  });

  it("only intercepts drags that carry files", async () => {
    const { drops } = await listening({ native: false });
    // A text or link drag is not ours: no enter/over/leave payloads.
    window.dispatchEvent(drag("dragenter", ["text/plain"]));
    window.dispatchEvent(drag("dragover", ["text/plain"]));
    window.dispatchEvent(drag("dragleave", ["text/plain"]));
    expect(drops).toEqual([]);
    // A file drag does report enter/over/leave.
    window.dispatchEvent(drag("dragenter", ["Files"]));
    window.dispatchEvent(drag("dragover", ["Files"]));
    window.dispatchEvent(drag("dragleave", ["Files"]));
    expect(drops.map((d) => d.type)).toEqual(["enter", "over", "leave"]);
  });

  it("ends a file drag when dragleave carries no types", async () => {
    // Escape cancelling a drag fires dragleave with no usable DataTransfer.
    const { drops } = await listening({ native: false });
    window.dispatchEvent(drag("dragenter", ["Files"]));
    const cancel = new Event("dragleave");
    Object.defineProperty(cancel, "dataTransfer", { value: null });
    window.dispatchEvent(cancel);
    expect(drops.map((d) => d.type)).toEqual(["enter", "leave"]);
  });

  it("uploads an empty file list as an empty drop", async () => {
    // A file drag the browser refuses to expose: types says Files, files is empty.
    const { drops } = await listening({ native: false });
    window.dispatchEvent(drop([], ["Files"]));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(drops).toHaveLength(1);
    expect(drops[0]).toMatchObject({ type: "drop", paths: [] });
  });

  it("maps the host's drag-drop type through instead of turning every one into a drop", async () => {
    // The native helper sends enter/over/leave/drop, and `over` alone arrives
    // ~every 30 ms. Turning all of them into a drop would rain handleDrop([])
    // calls on the composer.
    const { socket, drops } = await listening({ native: true });
    socket.deliver(JSON.stringify({ event: "host:drag-drop", payload: { type: "enter", paths: [] } }));
    socket.deliver(JSON.stringify({ event: "host:drag-drop", payload: { type: "over" } }));
    socket.deliver(JSON.stringify({ event: "host:drag-drop", payload: { type: "leave" } }));
    expect(drops.map((d) => d.type)).toEqual(["enter", "over", "leave"]);
    expect(drops.filter((d) => d.type === "drop")).toEqual([]);

    socket.deliver(
      JSON.stringify({ event: "host:drag-drop", payload: { type: "drop", paths: ["C:/Users/ada/a b.txt"] } }),
    );
    expect(drops[drops.length - 1]).toMatchObject({
      type: "drop",
      paths: ["C:/Users/ada/a b.txt"],
    });
  });
});
