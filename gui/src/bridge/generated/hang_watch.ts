// Typed command wrappers (hang_watch). `scripts/gen-gui-commands.mjs` reads the
// marker comment above each wrapper into data/gui/commands.json;
// src/host/commands.drift.test.ts checks the two agree.
// The typed wrappers are re-exported from ./commands.ts — import from there.
import { invoke } from "@tauri-apps/api/core";

// module: prefs
export async function hangHeartbeat(): Promise<void> {
  return invoke<void>("hang_heartbeat");
}

// module: prefs
export async function takeHangReport(): Promise<string | null> {
  return invoke<string | null>("take_hang_report");
}

