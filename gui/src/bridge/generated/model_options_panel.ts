// Typed command wrappers (model_options_panel). `scripts/gen-gui-commands.mjs` reads the
// marker comment above each wrapper into data/gui/commands.json;
// src/host/commands.drift.test.ts checks the two agree.
// The typed wrappers are re-exported from ./commands.ts — import from there.
import { invoke } from "@tauri-apps/api/core";

import type { CommandOutcome, ModelOptionsDto, ModelOptionsPatch } from "../../types";

// module: scopes — rejects with CommandError
export async function applyModelOptions(sessionId: string, cwd: string, serverUrl: string, model: string, patch: ModelOptionsPatch): Promise<CommandOutcome> {
  return invoke<CommandOutcome>("apply_model_options", { sessionId, cwd, serverUrl, model, patch });
}

// module: scopes
export async function getModelOptions(cwd: string, serverUrl: string, model: string): Promise<ModelOptionsDto> {
  return invoke<ModelOptionsDto>("get_model_options", { cwd, serverUrl, model });
}

