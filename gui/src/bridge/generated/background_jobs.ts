// Typed command wrappers (background_jobs). `scripts/gen-gui-commands.mjs` reads the
// marker comment above each wrapper into data/gui/commands.json;
// src/host/commands.drift.test.ts checks the two agree.
// The typed wrappers are re-exported from ./commands.ts — import from there.
import { invoke } from "@tauri-apps/api/core";

import type { BackgroundJobDto } from "../../types";

// module: workspace — rejects with CommandError
export async function listBackgroundJobs(sessionId: string): Promise<BackgroundJobDto[]> {
  return invoke<BackgroundJobDto[]>("list_background_jobs", { sessionId });
}

