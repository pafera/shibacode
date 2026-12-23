// Typed command wrappers (mod). `scripts/gen-gui-commands.mjs` reads the
// marker comment above each wrapper into data/gui/commands.json;
// src/host/commands.drift.test.ts checks the two agree.
// The typed wrappers are re-exported from ./commands.ts — import from there.
import { invoke } from "@tauri-apps/api/core";

import type { CommandOutcome, GuiCommand } from "../../types";

// module: palette — rejects with String
export async function confirmCommand(cwd: string, action: string, message: string, paths: string[]): Promise<CommandOutcome> {
  return invoke<CommandOutcome>("confirm_command", { cwd, action, message, paths });
}

// module: palette
export async function listGuiCommands(): Promise<GuiCommand[]> {
  return invoke<GuiCommand[]>("list_gui_commands");
}

// module: palette — rejects with String
export async function revertHunk(cwd: string, path: string, hunk: number): Promise<CommandOutcome> {
  return invoke<CommandOutcome>("revert_hunk", { cwd, path, hunk });
}

// module: palette — rejects with String
export async function runCommand(sessionId: string, cwd: string, line: string): Promise<CommandOutcome> {
  return invoke<CommandOutcome>("run_command", { sessionId, cwd, line });
}

