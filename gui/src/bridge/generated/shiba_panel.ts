// Typed command wrappers (shiba_panel). `scripts/gen-gui-commands.mjs` reads the
// marker comment above each wrapper into data/gui/commands.json;
// src/host/commands.drift.test.ts checks the two agree.
// The typed wrappers are re-exported from ./commands.ts — import from there.
import { invoke } from "@tauri-apps/api/core";

// module: prefs
export async function getShibaDesign(cwd: string): Promise<string> {
  return invoke<string>("get_shiba_design", { cwd });
}

// module: prefs — rejects with String
export async function saveShibaDesign(cwd: string, design: string): Promise<void> {
  return invoke<void>("save_shiba_design", { cwd, design });
}

