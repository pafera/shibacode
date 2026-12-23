// Typed command wrappers (appearance). `scripts/gen-gui-commands.mjs` reads the
// marker comment above each wrapper into data/gui/commands.json;
// src/host/commands.drift.test.ts checks the two agree.
// The typed wrappers are re-exported from ./commands.ts — import from there.
import { invoke } from "@tauri-apps/api/core";

import type { AppearanceDto } from "../../types";

// module: prefs
export async function getAppearance(): Promise<AppearanceDto> {
  return invoke<AppearanceDto>("get_appearance");
}

// module: prefs
export async function getGuiKeybindings(): Promise<Record<string, string>> {
  return invoke<Record<string, string>>("get_gui_keybindings");
}

// module: prefs
export async function getUiSettings(): Promise<AppearanceDto> {
  return invoke<AppearanceDto>("get_ui_settings");
}

// module: prefs — rejects with CommandError
export async function saveAppearance(appearance: AppearanceDto): Promise<void> {
  return invoke<void>("save_appearance", { appearance });
}

// module: prefs — rejects with CommandError
export async function saveGuiKeybinding(action: string, chord: string): Promise<void> {
  return invoke<void>("save_gui_keybinding", { action, chord });
}

// module: prefs — rejects with CommandError
export async function saveUiSettings(uiScalePercent: number | null, uiFont: string | null, terminalFont: string | null, showThinking: boolean | null, uiFontSize: number | null, terminalFontSize: number | null, copyOnSelect: boolean | null): Promise<void> {
  return invoke<void>("save_ui_settings", { uiScalePercent, uiFont, terminalFont, showThinking, uiFontSize, terminalFontSize, copyOnSelect });
}

