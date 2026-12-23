// Typed command wrappers (sidebar). `scripts/gen-gui-commands.mjs` reads the
// marker comment above each wrapper into data/gui/commands.json;
// src/host/commands.drift.test.ts checks the two agree.
// The typed wrappers are re-exported from ./commands.ts — import from there.
import { invoke } from "@tauri-apps/api/core";

// module: prefs
export async function getSidebarWidth(): Promise<number | null> {
  return invoke<number | null>("get_sidebar_width");
}

// module: prefs — rejects with String
export async function saveSidebarWidth(widthPercent: number | null): Promise<void> {
  return invoke<void>("save_sidebar_width", { widthPercent });
}

