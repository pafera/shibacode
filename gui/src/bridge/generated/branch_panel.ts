// Typed command wrappers (branch_panel). `scripts/gen-gui-commands.mjs` reads the
// marker comment above each wrapper into data/gui/commands.json;
// src/host/commands.drift.test.ts checks the two agree.
// The typed wrappers are re-exported from ./commands.ts — import from there.
import { invoke } from "@tauri-apps/api/core";

import type { BranchDto, CommandOutcome } from "../../types";

// module: workspace — rejects with String
export async function listBranches(path: string): Promise<BranchDto[]> {
  return invoke<BranchDto[]>("list_branches", { path });
}

// module: workspace — rejects with String
export async function switchBranch(sessionId: string, nodeId: string): Promise<CommandOutcome> {
  return invoke<CommandOutcome>("switch_branch", { sessionId, nodeId });
}

