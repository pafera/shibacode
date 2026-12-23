// `@tauri-apps/api/event` over the IPC socket. An event frame fans out to
// every listener.
import { transport } from "./transport";

export type UnlistenFn = () => void;

export interface Event<T> {
  event: string;
  id: number;
  payload: T;
}

export type EventCallback<T> = (event: Event<T>) => void;

let nextEventId = 1;

/** Listen for `event`; resolves with the unlisten fn, as Tauri's does. */
export async function listen<T>(event: string, handler: EventCallback<T>): Promise<UnlistenFn> {
  const id = nextEventId++;
  const off = transport().on(event, (payload) => {
    handler({ event, id, payload: payload as T });
  });
  return () => off();
}

export async function once<T>(event: string, handler: EventCallback<T>): Promise<UnlistenFn> {
  const off = await listen<T>(event, (e) => {
    off();
    handler(e);
  });
  return off;
}

/** Tauri's `emit` is host-to-page only here; kept so a call site typechecks. */
export async function emit(event: string, payload?: unknown): Promise<void> {
  await transport().request("host:emit", { event, payload: payload ?? null });
}
