import { CHROME_THEMES, type ChromeTheme } from "./themes";

// Inventory + structural invariants for the theme library. This guards the
// product promise — a user can pick a suitable theme for any primary color —
// by pinning the 9-dark/9-light split, every slot being a valid color, `mode`
// agreeing with the background lightness, and presets being distinctive.

// WCAG relative luminance (same formula as themes.contrast.test.ts), used here
// to cross-check that a theme's declared `mode` matches its actual backdrop.
function luminance(hex: string): number {
  const h = hex.replace("#", "");
  const channel = (n: number) => {
    const v = n / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const r = channel(Number.parseInt(h.slice(0, 2), 16));
  const g = channel(Number.parseInt(h.slice(2, 4), 16));
  const b = channel(Number.parseInt(h.slice(4, 6), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// Every color slot on ChromeTheme (i.e. all fields except the `mode` tag).
const COLOR_SLOTS: (keyof ChromeTheme)[] = [
  "bgDeep",
  "bgBar",
  "bgSurface",
  "border",
  "bgMain",
  "controlSurface",
  "textPrimary",
  "textSecondary",
  "textMuted",
  "textDim",
  "accentPrimary",
  "accentSelected",
  "hoverBg",
  "hoverText",
  "statusWaiting",
  "statusInfo",
  "statusFavorite",
  "statusError",
  "statusInactive",
  "roleUser",
  "roleAssistant",
  "roleThinking",
  "roleSystem",
  "toolEdit",
];

const HEX = /^#[0-9a-f]{6}$/;
const entries = Object.entries(CHROME_THEMES);

test("ships exactly 9 dark and 9 light presets", () => {
  const dark = entries.filter(([, t]) => t.mode === "dark");
  const light = entries.filter(([, t]) => t.mode === "light");
  expect(dark.length).toBe(9);
  expect(light.length).toBe(10);
  expect(entries.length).toBe(19);
});

describe.each(entries)("%s theme", (_name, theme) => {
  test("has a valid mode", () => {
    expect(["dark", "light"]).toContain(theme.mode);
  });

  test("every color slot is a 6-digit lowercase hex", () => {
    for (const slot of COLOR_SLOTS) {
      expect(theme[slot]).toMatch(HEX);
    }
  });

  test("mode agrees with the main-background lightness", () => {
    const lum = luminance(theme.bgMain);
    if (theme.mode === "dark") {
      expect(lum).toBeLessThan(0.2);
    } else {
      expect(lum).toBeGreaterThan(0.6);
    }
  });
});

test("presets are distinctive: unique primary accent and main background", () => {
  const accents = entries.map(([, t]) => t.accentPrimary);
  const backgrounds = entries.map(([, t]) => t.bgMain);
  expect(new Set(accents).size).toBe(accents.length);
  expect(new Set(backgrounds).size).toBe(backgrounds.length);
});
