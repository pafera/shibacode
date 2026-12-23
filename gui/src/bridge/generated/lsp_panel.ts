// Typed command wrappers (lsp_panel). `scripts/gen-gui-commands.mjs` reads the
// marker comment above each wrapper into data/gui/commands.json;
// src/host/commands.drift.test.ts checks the two agree.
// The typed wrappers are re-exported from ./commands.ts — import from there.
import { invoke } from "@tauri-apps/api/core";

import type { CommandOutcome, LspLanguageDto } from "../../types";

// module: integrations — rejects with CommandError
export async function clearAllLspOverrides(): Promise<CommandOutcome> {
  return invoke<CommandOutcome>("clear_all_lsp_overrides");
}

// module: integrations — rejects with CommandError
export async function clearLspOverride(language: string): Promise<CommandOutcome> {
  return invoke<CommandOutcome>("clear_lsp_override", { language });
}

// module: integrations — rejects with CommandError
export async function getLspLanguage(language: string): Promise<LspLanguageDto> {
  return invoke<LspLanguageDto>("get_lsp_language", { language });
}

// module: integrations
export async function listLspLanguages(): Promise<LspLanguageDto[]> {
  return invoke<LspLanguageDto[]>("list_lsp_languages");
}

// module: integrations — rejects with CommandError
export async function setLspOverride(language: string, binary: string): Promise<CommandOutcome> {
  return invoke<CommandOutcome>("set_lsp_override", { language, binary });
}

