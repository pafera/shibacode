// Typed command wrappers (approval_preview). `scripts/gen-gui-commands.mjs` reads the
// marker comment above each wrapper into data/gui/commands.json;
// src/host/commands.drift.test.ts checks the two agree.
// The typed wrappers are re-exported from ./commands.ts — import from there.
import { invoke } from "@tauri-apps/api/core";

import type { ApprovalPreview } from "../../types";

// module: workspace
export async function approvalPreview(cwd: string, toolName: string, arguments_: string): Promise<ApprovalPreview[]> {
  return invoke<ApprovalPreview[]>("approval_preview", { cwd, toolName, arguments: arguments_ });
}

