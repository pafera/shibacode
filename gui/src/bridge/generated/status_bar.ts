// Typed command wrappers (status_bar). `scripts/gen-gui-commands.mjs` reads the
// marker comment above each wrapper into data/gui/commands.json;
// src/host/commands.drift.test.ts checks the two agree.
// The typed wrappers are re-exported from ./commands.ts — import from there.
import { invoke } from "@tauri-apps/api/core";

import type { CostSummaryResponse, StatusSnapshot } from "../../types";

// module: costs — rejects with String
export async function costSummary(range: string, sessionId: string, month: string, refresh: boolean): Promise<CostSummaryResponse> {
  return invoke<CostSummaryResponse>("cost_summary", { range, sessionId, month, refresh });
}

// module: status — rejects with String
export async function statusSnapshot(cwd: string, serverUrl: string, model: string, sessionCostMillicents: number, sessionUnpricedPromptTokens: number, sessionUnpricedCompletionTokens: number, sessionUnpricedRequestCount: number, sessionUnpricedCachedPromptTokens: number): Promise<StatusSnapshot> {
  return invoke<StatusSnapshot>("status_snapshot", { cwd, serverUrl, model, sessionCostMillicents, sessionUnpricedPromptTokens, sessionUnpricedCompletionTokens, sessionUnpricedRequestCount, sessionUnpricedCachedPromptTokens });
}

