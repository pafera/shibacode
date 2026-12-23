// Typed command wrappers (sound_panel). `scripts/gen-gui-commands.mjs` reads the
// marker comment above each wrapper into data/gui/commands.json;
// src/host/commands.drift.test.ts checks the two agree.
// The typed wrappers are re-exported from ./commands.ts — import from there.
import { invoke } from "@tauri-apps/api/core";

// module: prefs
export async function getSoundSettings(cwd: string): Promise<Record<string, string>> {
  return invoke<Record<string, string>>("get_sound_settings", { cwd });
}

// module: prefs — rejects with CommandError
export async function readSoundFile(path: string): Promise<string> {
  return invoke<string>("read_sound_file", { path });
}

// module: prefs — rejects with CommandError
export async function saveSoundSettings(cwd: string, paths: Record<string, string>): Promise<void> {
  return invoke<void>("save_sound_settings", { cwd, paths });
}

// module: prefs
export async function webviewAudioProblem(): Promise<string | null> {
  return invoke<string | null>("webview_audio_problem");
}

