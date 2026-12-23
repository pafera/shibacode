import { CHROME_THEMES, type ChromeTheme } from "./themes";
import { readableTextColor } from "./uiTheme";

// WCAG 2.1 relative-luminance contrast. Every color a user can read against a
// surface must clear a legibility floor, in *every* preset — this test is the
// guardrail so a future palette tweak can't reintroduce a washed-out slot (the
// bug that motivated the per-theme contrast pass).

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

function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

// The backgrounds that actually carry text. `controlSurface` is excluded: it
// only ever hosts primary/accent text (inputs, active swatch), never the dim
// or status slots, so its pairings are not real and would force needless
// palette churn (see resolveUiThemeColors usage + the component audit).
const TEXT_BACKGROUNDS: (keyof ChromeTheme)[] = ["bgMain", "bgDeep", "bgBar", "bgSurface"];

// Every slot a user reads as a glyph/label somewhere in the UI.
const FOREGROUNDS: (keyof ChromeTheme)[] = [
  "textPrimary",
  "textSecondary",
  "textMuted",
  "textDim",
  "accentPrimary",
  "accentSelected",
  "statusWaiting",
  "statusInfo",
  "statusFavorite",
  "statusError",
  "statusInactive",
  // Per-output-type role slots also carry readable glyphs (colored user text,
  // tool names, thinking/system labels), so they must clear the floor too.
  "roleUser",
  "roleAssistant",
  "roleThinking",
  "roleSystem",
  "toolEdit",
];

const AA_LARGE = 3.0; // UI text / large / de-emphasized floor
const AA_NORMAL = 4.5; // body message text

describe.each(Object.entries(CHROME_THEMES))("%s theme contrast", (_name, theme) => {
  test.each(FOREGROUNDS)("%s clears the AA-large floor on every text surface", (fg) => {
    for (const bg of TEXT_BACKGROUNDS) {
      const ratio = contrast(theme[fg], theme[bg]);
      expect(ratio).toBeGreaterThanOrEqual(AA_LARGE);
    }
  });

  // Slots that carry real message text must clear the stricter AA-normal bar
  // against the lightest dark surface (the worst case among the dark backdrops).
  test.each(["textPrimary", "statusError", "statusWaiting"] as (keyof ChromeTheme)[])(
    "%s clears AA-normal on the panel surface",
    (fg) => {
      expect(contrast(theme[fg], theme.bgSurface)).toBeGreaterThanOrEqual(AA_NORMAL);
    },
  );
});

// Input backgrounds (`hoverBg`) must guarantee AA-normal contrast with the
// computed safe text colour `readableTextColor(hoverBg)`, which `applyAppearanceTheme`
// stores on `--ui-hover-text-contrast`.
describe.each(Object.entries(CHROME_THEMES))("%s hoverBg input contrast", (_name, theme) => {
  test("readableTextColor(hoverBg) on hoverBg clears AA-normal", () => {
    const safeText = readableTextColor(theme.hoverBg);
    expect(contrast(safeText, theme.hoverBg)).toBeGreaterThanOrEqual(AA_NORMAL);
  });
});
