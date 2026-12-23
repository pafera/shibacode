// Derive an xterm.js ITheme from the active chrome theme (no separate
// terminal-theme picker/persistence): ANSI colors map onto the semantic slots
// that already carry those hues (error->red, favorite->green, accent->blue, …).

import type { ITheme } from "@xterm/xterm";
import type { AppearanceConfig } from "./types";
import { colorWithAlpha, mixColors, resolveUiThemeColors } from "./uiTheme";

// Lift a hue toward white for the ANSI "bright" variant.
function bright(hex: string): string {
  return mixColors("#ffffff", hex, 0.35);
}

// Build the xterm ITheme for the given appearance. Pure, so it's unit-testable
// and cheap to call from TerminalTab on every theme change.
export function resolveTerminalTheme(appearance: AppearanceConfig): ITheme {
  const c = resolveUiThemeColors(appearance);
  return {
    background: c.bg_deep,
    foreground: c.text_primary,
    cursor: c.accent_primary,
    cursorAccent: c.bg_deep,
    selectionBackground: colorWithAlpha(c.accent_selected, 0.35),
    // Normal ANSI 0-7: each routed to the slot that already carries that hue.
    black: c.bg_deep,
    red: c.status_error,
    green: c.status_favorite,
    yellow: c.status_waiting,
    blue: c.accent_primary,
    magenta: c.accent_selected,
    cyan: c.status_info,
    white: c.text_secondary,
    // Bright ANSI 8-15: dim grey for black, the same hues lifted for the rest,
    // and the brightest text slot for white.
    brightBlack: c.text_dim,
    brightRed: bright(c.status_error),
    brightGreen: bright(c.status_favorite),
    brightYellow: bright(c.status_waiting),
    brightBlue: bright(c.accent_primary),
    brightMagenta: bright(c.accent_selected),
    brightCyan: bright(c.status_info),
    brightWhite: c.text_primary,
  };
}
