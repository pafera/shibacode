import { render, screen, fireEvent } from "@testing-library/react";
import { beforeEach, vi } from "vitest";
import { ThemePanel } from "./ThemePanel";
import { useThemeStore } from "../stores/theme";
import { DEFAULT_APPEARANCE } from "../theme/types";

// The store debounces a save_appearance invoke; stub it so nothing hits Tauri.
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn().mockResolvedValue(undefined) }));

beforeEach(() => {
  useThemeStore.setState({ appearance: DEFAULT_APPEARANCE });
});

test("renders preset buttons grouped by mode and a known slot label", () => {
  render(<ThemePanel onClose={() => {}} />);
  // Dark and light group headers.
  expect(screen.getByText("DARK")).toBeVisible();
  expect(screen.getByText("LIGHT")).toBeVisible();
  // A sampling of presets from each mode, including newly added ones.
  expect(screen.getByText("Mocha")).toBeVisible();
  expect(screen.getByText("Dracula")).toBeVisible();
  expect(screen.getByText("Ember")).toBeVisible();
  expect(screen.getByText("Meadow")).toBeVisible();
  expect(screen.getByText("LCARS Light")).toBeVisible();
  expect(screen.getByText("Highlighter")).toBeVisible();
  expect(screen.getByText("Primary text")).toBeVisible();
});

test("clicking a preset selects it", () => {
  render(<ThemePanel onClose={() => {}} />);
  fireEvent.click(screen.getByText("Dracula"));
  expect(useThemeStore.getState().appearance.ui_theme).toBe("Dracula");
});

test("changing a color input sets a per-slot override; Reset clears it", () => {
  render(<ThemePanel onClose={() => {}} />);
  const accent = screen.getByLabelText("Accent") as HTMLInputElement;

  // The Reset button for a slot is disabled until that slot is overridden.
  const resets = screen.getAllByText("Reset");
  const accentRow = accent.closest("div")!.parentElement!.parentElement!;
  const accentReset = accentRow.querySelector("button") as HTMLButtonElement;
  expect(accentReset.disabled).toBe(true);

  fireEvent.change(accent, { target: { value: "#ff0000" } });
  expect(useThemeStore.getState().appearance.ui_colors.accent_primary).toBe("#ff0000");
  expect(accentReset.disabled).toBe(false);

  fireEvent.click(accentReset);
  expect(useThemeStore.getState().appearance.ui_colors.accent_primary).toBeUndefined();

  // Sanity: there is a Reset per slot.
  expect(resets.length).toBeGreaterThan(1);
});

// RTL coverage behind the guard's substring-only floor.
test("renders as a labeled dialog and closes on Escape", () => {
  const onClose = vi.fn();
  render(<ThemePanel onClose={onClose} />);
  expect(screen.getByRole("dialog")).toHaveAttribute("aria-modal", "true");
  fireEvent.keyDown(window, { key: "Escape" });
  expect(onClose).toHaveBeenCalled();
});
