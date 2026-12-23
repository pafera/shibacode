// Typed command wrappers (fonts). `scripts/gen-gui-commands.mjs` reads the
// marker comment above each wrapper into data/gui/commands.json;
// src/host/commands.drift.test.ts checks the two agree.
// The typed wrappers are re-exported from ./commands.ts — import from there.
import { invoke } from "@tauri-apps/api/core";

import type { SystemFontsDto } from "../../types";

// module: prefs — rejects with String
export async function listSystemFonts(): Promise<SystemFontsDto> {
  return invoke<SystemFontsDto>("list_system_fonts");
}

