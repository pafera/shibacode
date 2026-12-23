// Typed command wrappers (goal_panel). `scripts/gen-gui-commands.mjs` reads the
// marker comment above each wrapper into data/gui/commands.json;
// src/host/commands.drift.test.ts checks the two agree.
// The typed wrappers are re-exported from ./commands.ts — import from there.
import { invoke } from "@tauri-apps/api/core";

import type { GoalDetailDto, GoalRunLogEntry, LiveGoal } from "../../types";

// module: extensions
export async function goalDetails(): Promise<GoalDetailDto[]> {
  return invoke<GoalDetailDto[]>("goal_details");
}

// module: extensions
export async function goalRunHistory(limit: number): Promise<GoalRunLogEntry[]> {
  return invoke<GoalRunLogEntry[]>("goal_run_history", { limit });
}

// module: extensions
export async function listGoals(): Promise<LiveGoal[]> {
  return invoke<LiveGoal[]>("list_goals");
}

