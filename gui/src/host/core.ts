// `@tauri-apps/api/core` reduced to the two things the front end uses
// from it (`rg -n 'from "@tauri-apps/api/core"' gui/src | rg -v test`).
import { transport } from "./transport";

/** A listener the host can revoke, as Tauri's plugin APIs return. */
export type PluginListener = { unregister(): Promise<void> };

/**
 * Invoke a host command. Rejections arrive as the host produced them — a string
 * for a `Result<T, String>` command, or `{"<Variant>": "<message>"}` for
 * `CommandError` — and `lib/invokeError.ts` formats either one.
 */
export function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  return transport().request(cmd, args ?? {}) as Promise<T>;
}
