// A native window delivers a drop as filesystem paths. A browser gets a `DataTransfer` with `File`s and no paths, so a
// drop either waits for the host's `host:drag-drop` event (native helper in
// front) or uploads the bytes to `POST /upload` and uses the returned paths.
import { readToken } from "./transport";
import { listen, type UnlistenFn } from "./event";
import { invoke } from "./core";

export type DragDropEvent =
  | { type: "enter"; paths: string[]; position: { x: number; y: number } }
  | { type: "over"; position: { x: number; y: number } }
  | { type: "drop"; paths: string[]; position: { x: number; y: number } }
  | { type: "leave" };

export interface DragDropEventEnvelope {
  payload: DragDropEvent;
}

export type DragDropHandler = (event: DragDropEventEnvelope) => void;

export interface Webview {
  onDragDropEvent(handler: DragDropHandler): Promise<UnlistenFn>;
}

/** Whether a native helper window is hosting us; set from the `host:ready` reply. */
let nativeHost = false;

export function setNativeHost(native: boolean): void {
  nativeHost = native;
}

/** True only once a native helper window has answered `host:ready`. A plain
 *  browser tab leaves it false, and so does a native window before the reply. */
export function isNativeHost(): boolean {
  return nativeHost;
}

/** Upload one dropped file and return the path the host stored it at. */
async function upload(file: File): Promise<string> {
  const response = await fetch("/upload", {
    method: "POST",
    headers: {
      "Content-Type": "application/octet-stream",
      "X-Shiba-Token": readToken(),
      "X-Shiba-Filename": encodeURIComponent(file.name),
    },
    body: file,
  });
  if (!response.ok) throw new Error(`upload failed: ${response.status}`);
  const body = (await response.json()) as { path: string };
  return body.path;
}

export function getCurrentWebview(): Webview {
  return {
    async onDragDropEvent(handler: DragDropHandler): Promise<UnlistenFn> {
      const position = (event: DragEvent) => ({ x: event.clientX, y: event.clientY });
      // Only a drag that carries files is ours to intercept: a text selection or
      // a link dragged inside the page must keep its normal drop behaviour.
      const carriesFiles = (event: DragEvent) =>
        Array.from(event.dataTransfer?.types ?? []).includes("Files");
      // A real dragleave can arrive with no `types` (Escape cancels the drag,
      // or the engine drops the DataTransfer after a drop), so once a file
      // drag has entered, any dragleave ends it.
      let inside = false;
      const enter = (event: DragEvent) => {
        if (!carriesFiles(event)) return;
        event.preventDefault();
        inside = true;
        handler({ payload: { type: "enter", paths: [], position: position(event) } });
      };
      const over = (event: DragEvent) => {
        if (!carriesFiles(event)) return;
        event.preventDefault();
        handler({ payload: { type: "over", position: position(event) } });
      };
      const leave = (event: DragEvent) => {
        if (!inside && !carriesFiles(event)) return;
        inside = false;
        handler({ payload: { type: "leave" } });
      };
      const drop = (event: DragEvent) => {
        if (!carriesFiles(event)) return;
        inside = false;
        event.preventDefault();
        const files = Array.from(event.dataTransfer?.files ?? []);
        if (files.length === 0) {
          handler({ payload: { type: "drop", paths: [], position: position(event) } });
          return;
        }
        if (nativeHost) {
          // The native helper already knows the real paths; its event carries them.
          return;
        }
        void Promise.all(files.map(upload))
          .then((paths) => {
            handler({ payload: { type: "drop", paths, position: position(event) } });
          })
          .catch((error) => console.error("drop upload failed:", error));
      };
      window.addEventListener("dragenter", enter);
      window.addEventListener("dragover", over);
      window.addEventListener("dragleave", leave);
      window.addEventListener("drop", drop);
      const offNative = await listen<{ type?: string; paths?: string[]; position?: { x: number; y: number } }>(
        "host:drag-drop",
        (e) => {
          // The host's payload carries a `type` (enter/over/leave/drop). `over`
          // arrives ~every 30 ms, so mapping everything to a drop would rain
          // `handleDrop` calls on the composer.
          const type = e.payload.type ?? "drop";
          const at = e.payload.position ?? { x: 0, y: 0 };
          if (type === "enter") {
            handler({ payload: { type: "enter", paths: e.payload.paths ?? [], position: at } });
          } else if (type === "over") {
            handler({ payload: { type: "over", position: at } });
          } else if (type === "leave") {
            handler({ payload: { type: "leave" } });
          } else if (type === "drop") {
            handler({ payload: { type: "drop", paths: e.payload.paths ?? [], position: at } });
          }
        },
      );
      return () => {
        window.removeEventListener("dragenter", enter);
        window.removeEventListener("dragover", over);
        window.removeEventListener("dragleave", leave);
        window.removeEventListener("drop", drop);
        offNative();
      };
    },
  };
}

/** `host:ready`'s reply says whether the native window is in front of us. */
export async function probeNativeHost(): Promise<boolean> {
  const reply = await invoke<{ native?: boolean } | null>("host:ready", {}).catch(() => null);
  setNativeHost(Boolean(reply?.native));
  return nativeHost;
}
