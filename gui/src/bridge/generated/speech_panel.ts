// Typed command wrappers (speech_panel). `scripts/gen-gui-commands.mjs` reads the
// marker comment above each wrapper into data/gui/commands.json;
// src/host/commands.drift.test.ts checks the two agree.
// The typed wrappers are re-exported from ./commands.ts — import from there.
import { invoke } from "@tauri-apps/api/core";

// module: prefs
export async function getSpeakEnabled(cwd: string): Promise<boolean> {
  return invoke<boolean>("get_speak_enabled", { cwd });
}

// module: prefs — rejects with String
export async function saveSpeakEnabled(cwd: string, enabled: boolean | null): Promise<void> {
  return invoke<void>("save_speak_enabled", { cwd, enabled });
}

