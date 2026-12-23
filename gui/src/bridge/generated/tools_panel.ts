// Typed command wrappers (tools_panel). `scripts/gen-gui-commands.mjs` reads the
// marker comment above each wrapper into data/gui/commands.json;
// src/host/commands.drift.test.ts checks the two agree.
// The typed wrappers are re-exported from ./commands.ts — import from there.
import { invoke } from "@tauri-apps/api/core";

import type { CommandOutcome } from "../../types";

// module: knobs
export async function getDisabledTools(cwd: string): Promise<string[]> {
  return invoke<string[]>("get_disabled_tools", { cwd });
}

// module: knobs
export async function getMaxToolCallsPerTurn(cwd: string): Promise<number | null> {
  return invoke<number | null>("get_max_tool_calls_per_turn", { cwd });
}

// module: knobs — rejects with String
export async function saveDisabledTools(cwd: string, sessionId: string, disabledTools: string[]): Promise<CommandOutcome> {
  return invoke<CommandOutcome>("save_disabled_tools", { cwd, sessionId, disabledTools });
}

// module: knobs — rejects with String
export async function saveMaxToolCallsPerTurn(cwd: string, sessionId: string, value: number | null): Promise<CommandOutcome> {
  return invoke<CommandOutcome>("save_max_tool_calls_per_turn", { cwd, sessionId, value });
}

