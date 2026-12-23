// Typed command wrappers (budget_panel). `scripts/gen-gui-commands.mjs` reads the
// marker comment above each wrapper into data/gui/commands.json;
// src/host/commands.drift.test.ts checks the two agree.
// The typed wrappers are re-exported from ./commands.ts — import from there.
import { invoke } from "@tauri-apps/api/core";

import type { BudgetSettingsDto, CommandOutcome } from "../../types";

// module: knobs — rejects with String
export async function applyBudgetSettings(sessionId: string, cwd: string, dailyTokens: string, dailyCents: string, monthlyCents: string): Promise<CommandOutcome> {
  return invoke<CommandOutcome>("apply_budget_settings", { sessionId, cwd, dailyTokens, dailyCents, monthlyCents });
}

// module: knobs — rejects with String
export async function getBudgetSettings(cwd: string): Promise<BudgetSettingsDto> {
  return invoke<BudgetSettingsDto>("get_budget_settings", { cwd });
}

