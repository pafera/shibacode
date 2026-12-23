// Typed command wrappers (voice). `scripts/gen-gui-commands.mjs` reads the
// marker comment above each wrapper into data/gui/commands.json;
// src/host/commands.drift.test.ts checks the two agree.
// The typed wrappers are re-exported from ./commands.ts — import from there.
import { invoke } from "@tauri-apps/api/core";

// module: voice — rejects with CommandError
export async function cancelVoice(sessionId: string): Promise<void> {
  return invoke<void>("cancel_voice", { sessionId });
}

// module: voice — rejects with CommandError
export async function startHandsFree(sessionId: string): Promise<void> {
  return invoke<void>("start_hands_free", { sessionId });
}

// module: voice — rejects with CommandError
export async function startVoice(sessionId: string): Promise<void> {
  return invoke<void>("start_voice", { sessionId });
}

// module: voice — rejects with CommandError
export async function stopHandsFree(sessionId: string): Promise<void> {
  return invoke<void>("stop_hands_free", { sessionId });
}

// module: voice — rejects with CommandError
export async function submitVoice(sessionId: string): Promise<void> {
  return invoke<void>("submit_voice", { sessionId });
}

