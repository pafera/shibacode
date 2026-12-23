// Typed command wrappers (time_limit_panel). `scripts/gen-gui-commands.mjs` reads the
// marker comment above each wrapper into data/gui/commands.json;
// src/host/commands.drift.test.ts checks the two agree.
// The typed wrappers are re-exported from ./commands.ts — import from there.
import { invoke } from "@tauri-apps/api/core";

import type { CommandOutcome, TimeLimitSettingsDto } from "../../types";

// module: knobs — rejects with String
export async function applyTimeLimits(sessionId: string, cwd: string, settings: TimeLimitSettingsDto): Promise<CommandOutcome> {
  return invoke<CommandOutcome>("apply_time_limits", { sessionId, cwd, settings });
}

// module: knobs — rejects with String
export async function getTimeLimitSettings(cwd: string): Promise<TimeLimitSettingsDto> {
  return invoke<TimeLimitSettingsDto>("get_time_limit_settings", { cwd });
}

