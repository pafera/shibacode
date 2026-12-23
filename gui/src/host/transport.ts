// The IPC channel: one WebSocket to the
// loopback server inside the shibacode process. Everything the front end can do
// goes through `request()`; events arrive on the same socket.
//
// Frame shapes:
//   request  {"id":<u64>,"cmd":"<name>","args":{...}}
//   reply    {"id":<u64>,"ok":<value>} | {"id":<u64>,"err":<rejection>}
//   event    {"event":"<name>","payload":<value>}
//   binary   byte 0 = 1, bytes 1-8 = PTY session id (big-endian i64), rest output

export type EventHandler = (payload: unknown) => void;

// The one call into the webview module. `webview.ts` imports `readToken` from
// here, so this is a cycle; both sides are hoisted function declarations used
// only after module evaluation, which ESM resolves.
import { setNativeHost } from "./webview";

type Pending = {
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
};

const TOKEN_KEY = "shibacode.token";
const RECONNECT_MIN_MS = 250;
const RECONNECT_MAX_MS = 5000;
const PTY_FRAME_TAG = 1;

/**
 * The token comes from the launch URL fragment (`#token=<hex>`), then from
 * sessionStorage so a reload keeps it. The fragment is dropped from the address
 * bar either way: a token in a visible URL ends up in a screenshot.
 */
export function readToken(): string {
  const hash = window.location.hash;
  let token = "";
  if (hash.startsWith("#token=")) token = hash.slice("#token=".length);
  if (!token) token = window.sessionStorage.getItem(TOKEN_KEY) ?? "";
  if (token) window.sessionStorage.setItem(TOKEN_KEY, token);
  if (hash) window.history.replaceState(null, "", window.location.pathname + window.location.search);
  return token;
}

export class Transport {
  private socket: WebSocket | null = null;
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private handlers = new Map<string, Set<EventHandler>>();
  private queue: string[] = [];
  private backoff = RECONNECT_MIN_MS;
  private closed = false;
  private lost = false;
  private token = "";

  constructor(private readonly url?: string) {}

  open(): void {
    if (this.socket || this.closed) return;
    this.token = this.token || readToken();
    const target = this.url ?? `ws://${window.location.host}/ipc?token=${encodeURIComponent(this.token)}`;
    const socket = new WebSocket(target);
    socket.binaryType = "arraybuffer";
    this.socket = socket;
    socket.onopen = () => {
      this.backoff = RECONNECT_MIN_MS;
      // The host answers `{native: <bool>}`: whether a native helper window is
      // in front of us, which decides how a drop delivers real paths. Without
      // this the shim believes it is in a browser and uploads every drop.
      void this.request("host:ready", {})
        .then((reply) => setNativeHost((reply as { native?: boolean } | null)?.native === true))
        .catch(() => undefined);
      const queued = this.queue;
      this.queue = [];
      for (const frame of queued) socket.send(frame);
      if (this.lost) {
        this.lost = false;
        // Events sent while the socket was down are gone: let the panes resync.
        window.dispatchEvent(new Event("shibacode:reconnected"));
      }
    };
    socket.onmessage = (message: MessageEvent) => this.receive(message.data);
    socket.onclose = () => this.lose();
    socket.onerror = () => this.lose();
  }

  close(): void {
    this.closed = true;
    this.socket?.close();
    this.socket = null;
  }

  request(cmd: string, args: Record<string, unknown> = {}): Promise<unknown> {
    const id = this.nextId++;
    const frame = JSON.stringify({ id, cmd, args });
    return new Promise<unknown>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      const socket = this.socket;
      if (socket && socket.readyState === WebSocket.OPEN) socket.send(frame);
      else if (socket) this.queue.push(frame);
      else {
        this.queue.push(frame);
        this.open();
      }
    });
  }

  /** Register a handler for one event name; the returned fn unregisters it. */
  on(event: string, handler: EventHandler): () => void {
    let set = this.handlers.get(event);
    if (!set) {
      set = new Set();
      this.handlers.set(event, set);
    }
    set.add(handler);
    return () => {
      set!.delete(handler);
      if (set!.size === 0) this.handlers.delete(event);
    };
  }

  /** Fan one event out to its handlers; exported for the pty frame decoder. */
  dispatch(event: string, payload: unknown): void {
    const set = this.handlers.get(event);
    if (!set) return;
    for (const handler of [...set]) handler(payload);
  }

  private receive(data: unknown): void {
    if (typeof data === "string") {
      this.receiveJson(data);
      return;
    }
    if (data instanceof ArrayBuffer) this.receiveBinary(new Uint8Array(data));
  }

  private receiveJson(text: string): void {
    let frame: Record<string, unknown>;
    try {
      frame = JSON.parse(text) as Record<string, unknown>;
    } catch {
      return;
    }
    if (typeof frame.event === "string") {
      this.dispatch(frame.event, frame.payload);
      return;
    }
    const id = frame.id;
    if (typeof id !== "number") return;
    const entry = this.pending.get(id);
    if (!entry) return;
    this.pending.delete(id);
    if ("ok" in frame) entry.resolve(frame.ok);
    else entry.reject(frame.err);
  }

  /**
   * A `pty_output` frame is binary, not JSON: byte 0 tags it, bytes 1-8 hold the
   * session id, the rest is the output. It is reshaped into the JSON event payload so
   * `TerminalTab` needs no binary-specific branch.
   */
  private receiveBinary(bytes: Uint8Array): void {
    if (bytes.length < 9 || bytes[0] !== PTY_FRAME_TAG) return;
    const view = new DataView(bytes.buffer, bytes.byteOffset + 1, 8);
    const sessionId = view.getBigInt64(0, false);
    this.dispatch("pty_output", {
      session_id: Number(sessionId),
      data: Array.from(bytes.subarray(9)),
    });
  }

  private lose(): void {
    this.socket = null;
    this.lost = true;
    for (const [, entry] of this.pending) entry.reject("connection to the shibacode host was lost");
    this.pending.clear();
    if (this.closed) return;
    const delay = this.backoff;
    this.backoff = Math.min(this.backoff * 2, RECONNECT_MAX_MS);
    window.setTimeout(() => this.open(), delay);
  }
}

let shared: Transport | null = null;

/** The process-wide transport; the first call opens the socket. */
export function transport(): Transport {
  if (!shared) {
    shared = new Transport();
    shared.open();
    installFocusReporting(shared);
    installNavGuard();
  }
  return shared;
}

/** Reset for tests: drop the singleton without touching the DOM. */
export function resetTransport(): void {
  shared?.close();
  shared = null;
}

/** Test seam: install a transport the test owns (so its socket is observable). */
export function setTransportForTest(t: Transport): void {
  shared = t;
}

function installFocusReporting(t: Transport): void {
  const report = () => {
    void t.request("host:focus", { focused: document.hasFocus() }).catch(() => undefined);
  };
  window.addEventListener("focus", report);
  window.addEventListener("blur", report);
  document.addEventListener("visibilitychange", report);
}

/**
 * Navigation off the app's origin is refused. In a browser that guard is a
 * capture-phase click listener, because the page can navigate itself.
 */
function installNavGuard(): void {
  document.addEventListener(
    "click",
    (event) => {
      const target = event.target as Element | null;
      const anchor = target?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!anchor) return;
      const href = anchor.getAttribute("href");
      if (!href || href.startsWith("#")) return;
      let resolved: URL;
      try {
        resolved = new URL(href, window.location.href);
      } catch {
        return;
      }
      if (resolved.origin === window.location.origin) return;
      event.preventDefault();
      event.stopPropagation();
    },
    true,
  );
}
