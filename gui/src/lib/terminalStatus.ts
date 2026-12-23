// Live per-terminal state for the Sidebar's Active Sessions leaves. A plain
// Map, not a store, for the same reason as tabSnapshotRegistry: the pty id is
// imperative pane state held in a ref inside TerminalTab, not serializable data.
import type { PtyStatus } from "../types";

/** tabId -> getter for that tab's pty session id (null until spawn resolves). */
export const terminalPtyRegistry = new Map<string, () => number | null>();

/** What a terminal leaf shows: the running command, else the live cwd, else
 *  the cwd the shell was spawned in (before the first status reply arrives). */
export function terminalLeafLabel(status: PtyStatus | null, spawnCwd: string): string {
  return status?.command || status?.cwd || spawnCwd;
}
