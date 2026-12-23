// Typed command wrappers (parallel_panel). `scripts/gen-gui-commands.mjs` reads the
// marker comment above each wrapper into data/gui/commands.json;
// src/host/commands.drift.test.ts checks the two agree.
// The typed wrappers are re-exported from ./commands.ts — import from there.
import { invoke } from "@tauri-apps/api/core";

import type { CommandOutcome, ParallelSettings } from "../../types";

// module: knobs — rejects with String
export async function applyParallelSetting(sessionId: string, cwd: string, key: string, value: number | null): Promise<CommandOutcome> {
  return invoke<CommandOutcome>("apply_parallel_setting", { sessionId, cwd, key, value });
}

// module: knobs — rejects with String
export async function getParallelSettings(cwd: string): Promise<ParallelSettings> {
  return invoke<ParallelSettings>("get_parallel_settings", { cwd });
}

