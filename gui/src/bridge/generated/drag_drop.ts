// Typed command wrappers (drag_drop). `scripts/gen-gui-commands.mjs` reads the
// marker comment above each wrapper into data/gui/commands.json;
// src/host/commands.drift.test.ts checks the two agree.
// The typed wrappers are re-exported from ./commands.ts — import from there.
import { invoke } from "@tauri-apps/api/core";

// module: window — rejects with CommandError
export async function readDroppedImage(path: string): Promise<string> {
  return invoke<string>("read_dropped_image", { path });
}

