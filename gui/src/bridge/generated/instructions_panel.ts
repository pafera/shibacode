// Typed command wrappers (instructions_panel). `scripts/gen-gui-commands.mjs` reads the
// marker comment above each wrapper into data/gui/commands.json;
// src/host/commands.drift.test.ts checks the two agree.
// The typed wrappers are re-exported from ./commands.ts — import from there.
import { invoke } from "@tauri-apps/api/core";

// module: knobs
export async function getExtraInstructionFiles(cwd: string): Promise<string[]> {
  return invoke<string[]>("get_extra_instruction_files", { cwd });
}

// module: knobs — rejects with String
export async function saveExtraInstructionFiles(cwd: string, files: string[]): Promise<void> {
  return invoke<void>("save_extra_instruction_files", { cwd, files });
}

