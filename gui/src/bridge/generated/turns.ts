// Typed command wrappers (turns). `scripts/gen-gui-commands.mjs` reads the
// marker comment above each wrapper into data/gui/commands.json;
// src/host/commands.drift.test.ts checks the two agree.
// The typed wrappers are re-exported from ./commands.ts — import from there.
import { invoke } from "@tauri-apps/api/core";

import type { TurnInfo } from "../../types";

// module: modes
export async function backgroundWake(sessionId: string): Promise<boolean> {
  return invoke<boolean>("background_wake", { sessionId });
}

// module: modes
export async function getTurnHistory(sessionId: string): Promise<TurnInfo[]> {
  return invoke<TurnInfo[]>("get_turn_history", { sessionId });
}

// module: modes
export async function recordTurnComplete(sessionId: string, turn: TurnInfo): Promise<void> {
  return invoke<void>("record_turn_complete", { sessionId, turn });
}

// module: modes
export async function stopBackgroundAgents(sessionId: string): Promise<boolean> {
  return invoke<boolean>("stop_background_agents", { sessionId });
}

