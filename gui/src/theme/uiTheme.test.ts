import {
  applyAppearanceTheme,
  colorWithAlpha,
  mixColors,
  normalizeHexColor,
  readableTextColor,
  resolveUiThemeColors,
  toolColorVar,
} from "./uiTheme";
import { CHROME_THEMES } from "./themes";
import { DEFAULT_APPEARANCE } from "./types";

test("the default (Mocha) resolves to the historical hardcoded hexes", () => {
  const r = resolveUiThemeColors(DEFAULT_APPEARANCE);
  // Visual-neutrality guarantee: these are the pre-theme inline literals.
  expect(r.text_primary).toBe("#cdd6f4");
  expect(r.text_dim).toBe("#6c7086");
  expect(r.bg_surface).toBe("#1e1e2e");
  expect(r.border).toBe("#313244");
  expect(r.accent_primary).toBe("#89b4fa");
  expect(r.status_favorite).toBe("#a6e3a1");
  expect(r.status_error).toBe("#f38ba8");
});

test("a sparse override replaces only that slot", () => {
  const r = resolveUiThemeColors({ ui_theme: "Mocha", ui_colors: { accent_primary: "#ff0000" } });
  expect(r.accent_primary).toBe("#ff0000");
  expect(r.text_primary).toBe("#cdd6f4"); // untouched
});

test("a 3-digit override is normalized to 6-digit lowercase", () => {
  const r = resolveUiThemeColors({ ui_theme: "Mocha", ui_colors: { border: "#ABC" } });
  expect(r.border).toBe("#aabbcc");
});

test("an invalid override is ignored (slot keeps the preset value)", () => {
  const r = resolveUiThemeColors({ ui_theme: "Mocha", ui_colors: { border: "not-a-color" } });
  expect(r.border).toBe(CHROME_THEMES.Mocha.border);
});

test("Highlighter preset resolves black-on-yellow hover", () => {
  const r = resolveUiThemeColors({ ui_theme: "Highlighter", ui_colors: {} });
  expect(r.hover_bg).toBe("#ffe033");
  expect(r.hover_text).toBe("#000000");
});

test("an unknown theme name falls back to Mocha", () => {
  const r = resolveUiThemeColors({ ui_theme: "DoesNotExist", ui_colors: {} });
  expect(r).toEqual(resolveUiThemeColors(DEFAULT_APPEARANCE));
});

test("color utilities compute known values", () => {
  expect(normalizeHexColor("#ABCDEF")).toBe("#abcdef");
  expect(normalizeHexColor("#abc")).toBe("#aabbcc");
  expect(normalizeHexColor("xyz")).toBeNull();
  // 50/50 mix of black and white is mid-gray.
  expect(mixColors("#ffffff", "#000000", 0.5)).toBe("#808080");
  expect(colorWithAlpha("#ffffff", 0.5)).toBe("rgba(255, 255, 255, 0.5)");
  // Dark background → light text; light background → dark text.
  expect(readableTextColor("#000000")).toBe("#f8fafc");
  expect(readableTextColor("#ffffff")).toBe("#020617");
  // Mid-bright chips (luminance in the ~0.18–0.42 band) read better with dark
  // text — picking by WCAG contrast ratio, not a high luminance threshold.
  expect(readableTextColor("#f38ba8")).toBe("#020617"); // Mocha salmon error pill
  expect(readableTextColor("#61afef")).toBe("#020617"); // Tokyo sky-blue info pill
  // Genuinely deep slots still take light text.
  expect(readableTextColor("#d20f39")).toBe("#f8fafc"); // Latte deep red (L≈0.14)
});

test("applyAppearanceTheme sets CSS variables on :root and body", () => {
  applyAppearanceTheme({ ui_theme: "Mocha", ui_colors: {} });
  const root = document.documentElement.style;
  expect(root.getPropertyValue("--ui-text-primary")).toBe("#cdd6f4");
  expect(root.getPropertyValue("--chrome-bg-surface")).toBe("#1e1e2e");
  // A derived var is present.
  expect(root.getPropertyValue("--ui-danger-bg")).not.toBe("");
  expect(document.body.style.color).toBe("rgb(205, 214, 244)");
  // The new per-output-type role vars are pushed too.
  expect(root.getPropertyValue("--ui-role-assistant")).toBe(CHROME_THEMES.Mocha.roleAssistant);
  expect(root.getPropertyValue("--ui-tool-edit")).toBe(CHROME_THEMES.Mocha.toolEdit);
});

test("toolColorVar maps each tool to its per-type CSS var", () => {
  // Read shares the user hue; write the success hue; edit its dedicated slot;
  // bash the assistant hue; glob the thinking hue; spawn the waiting hue.
  expect(toolColorVar("read_text_file")).toBe("var(--ui-role-user)");
  expect(toolColorVar("read_binary_file")).toBe("var(--ui-role-user)");
  expect(toolColorVar("write_file")).toBe("var(--ui-status-favorite)");
  expect(toolColorVar("edit_file")).toBe("var(--ui-tool-edit)");
  expect(toolColorVar("bash")).toBe("var(--ui-role-assistant)");
  expect(toolColorVar("glob")).toBe("var(--ui-role-thinking)");
  expect(toolColorVar("spawn_subagent")).toBe("var(--ui-status-waiting)");
  // Unknown tools fall back to the waiting hue.
  expect(toolColorVar("some_mcp_tool")).toBe("var(--ui-status-waiting)");
});
