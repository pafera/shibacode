import { resolveTerminalTheme } from "./terminalTheme";
import { DEFAULT_APPEARANCE } from "./types";
import { CHROME_THEMES } from "./themes";

test("derives the ANSI palette from the active preset's slots", () => {
  const t = resolveTerminalTheme(DEFAULT_APPEARANCE);
  const mocha = CHROME_THEMES.Mocha;
  expect(t.background).toBe(mocha.bgDeep);
  expect(t.foreground).toBe(mocha.textPrimary);
  expect(t.cursor).toBe(mocha.accentPrimary);
  expect(t.red).toBe(mocha.statusError);
  expect(t.green).toBe(mocha.statusFavorite);
  expect(t.yellow).toBe(mocha.statusWaiting);
  expect(t.blue).toBe(mocha.accentPrimary);
  expect(t.cyan).toBe(mocha.statusInfo);
});

test("switching preset changes the derived background", () => {
  const mocha = resolveTerminalTheme({ ui_theme: "Mocha", ui_colors: {} });
  const latte = resolveTerminalTheme({ ui_theme: "Latte", ui_colors: {} });
  expect(latte.background).toBe(CHROME_THEMES.Latte.bgDeep);
  expect(latte.background).not.toBe(mocha.background);
});

test("a per-slot override flows into the matching ANSI color", () => {
  const t = resolveTerminalTheme({ ui_theme: "Mocha", ui_colors: { status_error: "#ff0000" } });
  expect(t.red).toBe("#ff0000");
});

test("bright variants are lighter than their normal counterparts", () => {
  const t = resolveTerminalTheme(DEFAULT_APPEARANCE);
  // The bright red lifts the normal red toward white, so it must differ.
  expect(t.brightRed).not.toBe(t.red);
  expect(t.brightWhite).toBe(CHROME_THEMES.Mocha.textPrimary);
});
