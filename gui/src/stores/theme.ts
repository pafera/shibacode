import { create } from "zustand";
import { getAppearance, saveAppearance } from "../bridge/commands";
import type { AppearanceConfig, UiColorKey } from "../theme/types";
import { DEFAULT_APPEARANCE } from "../theme/types";
import { applyAppearanceTheme } from "../theme/uiTheme";
import type { AppearanceDto } from "../types";

// Debounce disk writes: a color picker fires onChange on every drag tick, and
// each save_appearance call rewrites the TOML. Coalesce bursts into one write.
let persistTimer: ReturnType<typeof setTimeout> | null = null;

// save_appearance only reads ui_theme/ui_colors off the DTO
// and preserves every other field already on disk, so this store — which
// only tracks those two — sends null for the rest; harmless by construction,
// not a partial write.
function toDto(appearance: AppearanceConfig): AppearanceDto {
  return {
    ui_theme: appearance.ui_theme,
    ui_colors: appearance.ui_colors,
    ui_scale_percent: null,
    ui_font: null,
    terminal_font: null,
    ui_font_size: null,
    terminal_font_size: null,
    show_thinking: null,
    copy_on_select: null,
  };
}

// Flush any pending persist immediately before the window closes.
function flushPendingPersist() {
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
    const appearance = useThemeStore.getState().appearance;
    saveAppearance(toDto(appearance)).catch((e) => console.error("save_appearance failed:", e));
  }
}

function persist(appearance: AppearanceConfig) {
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    saveAppearance(toDto(appearance)).catch((e) => console.error("save_appearance failed:", e));
  }, 200);
}

// Flush pending writes before the window closes.
window.addEventListener("beforeunload", flushPendingPersist);

export interface ThemeState {
  appearance: AppearanceConfig;
  setUiTheme(name: string): void;
  setUiColor(key: UiColorKey, value: string | null): void; // null clears the override
  loadFromBackend(): Promise<void>;
}

export const useThemeStore = create<ThemeState>()((set, get) => ({
  appearance: DEFAULT_APPEARANCE,

  setUiTheme: (name) => {
    const next: AppearanceConfig = { ...get().appearance, ui_theme: name };
    set({ appearance: next });
    applyAppearanceTheme(next);
    persist(next);
  },

  setUiColor: (key, value) => {
    const ui_colors = { ...get().appearance.ui_colors };
    if (value === null) delete ui_colors[key];
    else ui_colors[key] = value;
    const next: AppearanceConfig = { ...get().appearance, ui_colors };
    set({ appearance: next });
    applyAppearanceTheme(next);
    persist(next);
  },

  loadFromBackend: async () => {
    try {
      const dto = await getAppearance();
      const next: AppearanceConfig = {
        ui_theme: dto.ui_theme ?? DEFAULT_APPEARANCE.ui_theme,
        ui_colors: (dto.ui_colors ?? {}) as AppearanceConfig["ui_colors"],
      };
      set({ appearance: next });
      applyAppearanceTheme(next);
    } catch (e) {
      console.error("get_appearance failed:", e);
    }
  },
}));
