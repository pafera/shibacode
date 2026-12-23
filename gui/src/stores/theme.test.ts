import { beforeEach, vi, type Mock } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { useThemeStore } from "./theme";
import { DEFAULT_APPEARANCE } from "../theme/types";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

const mockInvoke = invoke as unknown as Mock;

beforeEach(() => {
  mockInvoke.mockReset();
  mockInvoke.mockResolvedValue(undefined); // default: persist writes resolve
  useThemeStore.setState({ appearance: DEFAULT_APPEARANCE });
});

test("loadFromBackend merges the persisted appearance and falls back on null theme", async () => {
  mockInvoke.mockResolvedValueOnce({ ui_theme: "Nord", ui_colors: { accent_primary: "#ff0000" } });
  await useThemeStore.getState().loadFromBackend();
  expect(useThemeStore.getState().appearance).toEqual({
    ui_theme: "Nord",
    ui_colors: { accent_primary: "#ff0000" },
  });

  mockInvoke.mockResolvedValueOnce({ ui_theme: null, ui_colors: {} });
  await useThemeStore.getState().loadFromBackend();
  expect(useThemeStore.getState().appearance.ui_theme).toBe(DEFAULT_APPEARANCE.ui_theme);
});

test("setUiColor sets then clears a single slot override", () => {
  useThemeStore.getState().setUiColor("border", "#abcdef");
  expect(useThemeStore.getState().appearance.ui_colors.border).toBe("#abcdef");
  useThemeStore.getState().setUiColor("border", null);
  expect(useThemeStore.getState().appearance.ui_colors.border).toBeUndefined();
});

test("a mutation persists (debounced) via save_appearance", () => {
  vi.useFakeTimers();
  useThemeStore.getState().setUiTheme("Dracula");
  // Not written synchronously — the write is debounced.
  expect(mockInvoke).not.toHaveBeenCalled();
  vi.runAllTimers();
  expect(mockInvoke).toHaveBeenCalledWith("save_appearance", {
    appearance: {
      ui_theme: "Dracula",
      ui_colors: {},
      ui_scale_percent: null,
      ui_font: null,
      terminal_font: null,
      ui_font_size: null,
      terminal_font_size: null,
      show_thinking: null,
      copy_on_select: null,
    },
  });
  vi.useRealTimers();
});
