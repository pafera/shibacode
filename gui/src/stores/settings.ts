import { create } from "zustand";
import {
  applyTimeLimits as applyTimeLimitsCmd,
  getGuiKeybindings,
  getTimeLimitSettings,
  getUiSettings,
  listSystemFonts,
  saveGuiKeybinding,
  saveUiSettings,
} from "../bridge/commands";
import type { CommandOutcome, TimeLimitSettingsDto } from "../types";

// Synchronous write-through cache: survives an abrupt exit that an async
// Tauri invoke might not complete before.
const LOCALSTORAGE_KEY = "shibacode-ui-settings";

// Called from every setter, no debounce window to lose data in.
function persistNow() {
  const { uiScalePercent, uiFont, terminalFont, showThinking, uiFontSize, terminalFontSize, copyOnSelect } = useSettingsStore.getState();
  const payload = {
    ui_scale_percent: uiScalePercent !== 100 ? uiScalePercent : null,
    ui_font: uiFont || null,
    terminal_font: terminalFont || null,
    show_thinking: showThinking !== true ? showThinking : null,
    ui_font_size: uiFontSize !== 13 ? uiFontSize : null,
    terminal_font_size: terminalFontSize !== 13 ? terminalFontSize : null,
    copy_on_select: copyOnSelect !== true ? copyOnSelect : null,
  };
  try {
    localStorage.setItem(LOCALSTORAGE_KEY, JSON.stringify(payload));
  } catch {
    /* storage full or unavailable */
  }
  saveUiSettings(
    payload.ui_scale_percent,
    payload.ui_font,
    payload.terminal_font,
    payload.show_thinking,
    payload.ui_font_size,
    payload.terminal_font_size,
    payload.copy_on_select,
  ).catch((e) => console.error("save_ui_settings failed:", e));
}

export interface SettingsState {
  uiScalePercent: number;
  uiFont: string;
  terminalFont: string;
  showThinking: boolean;
  uiFontSize: number;
  terminalFontSize: number;
  copyOnSelect: boolean;
  setUiScale(pct: number): void;
  setUiFont(font: string): void;
  setTerminalFont(font: string): void;
  setShowThinking(val: boolean): void;
  setUiFontSize(val: number): void;
  setTerminalFontSize(val: number): void;
  setCopyOnSelect(val: boolean): void;
  timeLimits: TimeLimitSettingsDto | null;
  setTimeLimits: (v: TimeLimitSettingsDto | null) => void;
  loadTimeLimits: (cwd: string) => Promise<void>;
  applyTimeLimits: (cwd: string, sessionId: string, dto: TimeLimitSettingsDto) => Promise<CommandOutcome>;
  guiKeybindings: Record<string, string>;
  loadGuiKeybindings(): Promise<void>;
  setGuiKeybinding(action: string, chord: string): void;
  isRecordingKeybinding: boolean;
  setIsRecordingKeybinding(val: boolean): void;
  availableFonts: string[];
  availableMonospaceFonts: string[];
  loadFonts(): Promise<void>;
  loadFromBackend(cwd?: string): Promise<void>;
}

export const useSettingsStore = create<SettingsState>()((set, get) => ({
  uiScalePercent: 100,
  uiFont: "",
  terminalFont: "",
  showThinking: true,
  uiFontSize: 13,
  terminalFontSize: 13,
  copyOnSelect: true,
  guiKeybindings: {},
  isRecordingKeybinding: false,
  availableFonts: [],
  availableMonospaceFonts: [],

  setUiScale: (pct) => {
    // Clamp to 60..=200, step of 10
    const clamped = Math.min(200, Math.max(60, Math.round(pct / 10) * 10));
    set({ uiScalePercent: clamped });
    persistNow();
  },

  setUiFont: (font) => {
    set({ uiFont: font });
    persistNow();
  },

  setTerminalFont: (font) => {
    set({ terminalFont: font });
    persistNow();
  },

  setShowThinking: (val) => {
    set({ showThinking: val });
    persistNow();
  },

  setUiFontSize: (val) => {
    const clamped = Math.min(28, Math.max(8, Math.round(val)));
    set({ uiFontSize: clamped });
    persistNow();
  },

  setTerminalFontSize: (val) => {
    const clamped = Math.min(28, Math.max(8, Math.round(val)));
    set({ terminalFontSize: clamped });
    persistNow();
  },

  setCopyOnSelect: (val) => {
    set({ copyOnSelect: val });
    persistNow();
  },

  timeLimits: null,

  setTimeLimits: (v) => set({ timeLimits: v }),

  loadTimeLimits: async (cwd) => {
    try {
      const dto = await getTimeLimitSettings(cwd);
      set({ timeLimits: dto });
    } catch (e) {
      console.error("get_time_limit_settings failed:", e);
    }
  },

  applyTimeLimits: async (cwd, sessionId, dto) => {
    return applyTimeLimitsCmd(sessionId, cwd, dto);
  },

  loadGuiKeybindings: async () => {
    try {
      const bindings = await getGuiKeybindings();
      set({ guiKeybindings: bindings });
    } catch (e) {
      console.error("get_gui_keybindings failed:", e);
    }
  },

  setGuiKeybinding: (action, chord) => {
    if (chord) {
      set((state) => ({ guiKeybindings: { ...state.guiKeybindings, [action]: chord } }));
    } else {
      set((state) => {
        const copy = { ...state.guiKeybindings };
        delete copy[action];
        return { guiKeybindings: copy };
      });
    }
    saveGuiKeybinding(action, chord).catch((e) => console.error("save_gui_keybinding failed:", e));
  },

  setIsRecordingKeybinding: (val) => set({ isRecordingKeybinding: val }),

  loadFonts: async () => {
    try {
      const result = await listSystemFonts();
      set({ availableFonts: result.font_families, availableMonospaceFonts: result.monospace_fonts });
    } catch (e) {
      console.error("list_system_fonts failed:", e);
    }
  },

  loadFromBackend: async (cwd?: string) => {
    try {
      const dto = await getUiSettings();
      // Overlay any value localStorage has that didn't reach the backend before the last exit.
      let localPayload: Record<string, unknown> | null = null;
      try {
        const raw = localStorage.getItem(LOCALSTORAGE_KEY);
        if (raw) localPayload = JSON.parse(raw);
      } catch {
        /* corrupt or missing */
      }
      set({
        uiScalePercent:
          (localPayload?.ui_scale_percent as number) ??
          dto.ui_scale_percent ??
          100,
        uiFont:
          (localPayload?.ui_font as string) ?? dto.ui_font ?? "",
        terminalFont:
          (localPayload?.terminal_font as string) ?? dto.terminal_font ?? "",
        uiFontSize:
          (localPayload?.ui_font_size as number) ?? dto.ui_font_size ?? 13,
        terminalFontSize:
          (localPayload?.terminal_font_size as number) ?? dto.terminal_font_size ?? 13,
        showThinking:
          (localPayload?.show_thinking as boolean) ??
          dto.show_thinking ??
          true,
        copyOnSelect:
          (localPayload?.copy_on_select as boolean) ??
          dto.copy_on_select ??
          true,
      });
      await get().loadGuiKeybindings();
      await get().loadFonts();
    } catch (e) {
      console.error("get_ui_settings failed:", e);
    }
  },
}));