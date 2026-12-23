// Resolve a named chrome theme + sparse overrides into concrete colors and
// push them onto CSS custom properties. Adapted from shibaterm's uiTheme.ts,
// trimmed to shibacode's slot set, plus two extra derived vars
// (--ui-success-bg, --ui-selected-row-bg).

import { CHROME_THEMES } from "./themes";
import type { AppearanceConfig, UiColorKey } from "./types";
import { UI_COLOR_KEYS } from "./types";

export interface ColorFieldMeta {
  key: UiColorKey;
  label: string;
  description: string;
}

export interface ColorFieldSection {
  title: string;
  fields: ColorFieldMeta[];
}

// Grouping + human labels for the per-slot custom color picker.
export const UI_COLOR_SECTIONS: ColorFieldSection[] = [
  {
    title: "SURFACES",
    fields: [
      { key: "bg_deep", label: "Deep surface", description: "Code blocks and darkest panels" },
      { key: "bg_bar", label: "Bars", description: "Tab bar and status bar" },
      { key: "bg_surface", label: "Panels", description: "Modals and active tabs" },
      { key: "bg_main", label: "Main background", description: "App backdrop and empty state" },
      { key: "border", label: "Borders", description: "Dividers and outlines" },
      { key: "control_surface", label: "Controls", description: "Inputs and neutral buttons" },
    ],
  },
  {
    title: "TEXT",
    fields: [
      { key: "text_primary", label: "Primary text", description: "Main labels and message text" },
      { key: "text_secondary", label: "Secondary text", description: "Field labels and helper text" },
      { key: "text_muted", label: "Muted text", description: "Metadata and section labels" },
      { key: "text_dim", label: "Dim text", description: "Hints and de-emphasized states" },
    ],
  },
  {
    title: "INTERACTION",
    fields: [
      { key: "accent_primary", label: "Accent", description: "Links, tool pills, primary accent" },
      { key: "accent_selected", label: "Selected", description: "Active tab, row, or session" },
      { key: "hover_bg", label: "Hover background", description: "Hovered rows" },
      { key: "hover_text", label: "Hover text", description: "Text on hovered rows" },
    ],
  },
  {
    title: "STATUS",
    fields: [
      { key: "status_waiting", label: "Waiting", description: "Warnings and pending states" },
      { key: "status_info", label: "Info", description: "Supportive informational accents" },
      { key: "status_favorite", label: "Success", description: "Success, added lines, active branch" },
      { key: "status_error", label: "Error", description: "Errors, removed lines, destructive" },
      { key: "status_inactive", label: "Inactive", description: "Ended and low-emphasis indicators" },
    ],
  },
  {
    title: "OUTPUT TYPES",
    fields: [
      { key: "role_user", label: "User", description: "User messages and the read tool" },
      { key: "role_assistant", label: "Assistant", description: "Assistant replies, bash tool, subagents" },
      { key: "role_thinking", label: "Thinking", description: "Extended thinking and the glob tool" },
      { key: "role_system", label: "System", description: "System and info messages" },
      { key: "tool_edit", label: "Edit tool", description: "The edit_file tool accent" },
    ],
  },
];

// Map a tool name to the CSS variable coloring it, mirroring the TUI's
// per-tool hues. Most tools reuse an existing role/status slot; only
// edit_file gets --ui-tool-edit. Unknown tools fall back to waiting.
export function toolColorVar(name: string): string {
  switch (name) {
    case "read_text_file":
    case "read_binary_file":
      return "var(--ui-role-user)";
    case "write_file":
      return "var(--ui-status-favorite)";
    case "edit_file":
      return "var(--ui-tool-edit)";
    case "bash":
      return "var(--ui-role-assistant)";
    case "glob":
      return "var(--ui-role-thinking)";
    case "spawn_subagent":
      return "var(--ui-status-waiting)";
    default:
      return "var(--ui-status-waiting)";
  }
}

const HEX_COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

export type ResolvedUiColors = Record<UiColorKey, string>;

// Normalize #rgb or #rrggbb to lowercase 6-digit form; null if not a hex color.
export function normalizeHexColor(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!HEX_COLOR_RE.test(trimmed)) return null;
  if (trimmed.length === 4) {
    return `#${trimmed
      .slice(1)
      .split("")
      .map((char) => `${char}${char}`)
      .join("")}`.toLowerCase();
  }
  return trimmed.toLowerCase();
}

function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const normalized = normalizeHexColor(hex);
  if (!normalized) return null;
  const digits = normalized.slice(1);
  return {
    r: Number.parseInt(digits.slice(0, 2), 16),
    g: Number.parseInt(digits.slice(2, 4), 16),
    b: Number.parseInt(digits.slice(4, 6), 16),
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((value) => value.toString(16).padStart(2, "0")).join("")}`;
}

// Linear blend of foreground over background, weighted by foregroundWeight (0..1).
export function mixColors(foreground: string, background: string, foregroundWeight: number): string {
  const fg = hexToRgb(foreground);
  const bg = hexToRgb(background);
  if (!fg || !bg) return foreground;
  const weight = Math.max(0, Math.min(1, foregroundWeight));
  return rgbToHex(
    Math.round(fg.r * weight + bg.r * (1 - weight)),
    Math.round(fg.g * weight + bg.g * (1 - weight)),
    Math.round(fg.b * weight + bg.b * (1 - weight)),
  );
}

// rgba(...) for hex at alpha.
export function colorWithAlpha(hex: string, alpha: number): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return `rgba(0, 0, 0, ${alpha})`;
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
}

// WCAG relative luminance (0..1) of a hex color; 0 for non-hex.
export function relativeLuminance(hex: string): number {
  const rgb = hexToRgb(hex);
  if (!rgb) return 0;
  const channel = (value: number) => {
    const normalized = value / 255;
    return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b);
}

// Near-black/white text candidates, off pure #000/#fff for a hint of slate tone.
const DARK_TEXT = "#020617";
const LIGHT_TEXT = "#f8fafc";

// WCAG contrast ratio between two relative luminances (order-independent).
function contrastRatio(a: number, b: number): number {
  const [hi, lo] = a >= b ? [a, b] : [b, a];
  return (hi + 0.05) / (lo + 0.05);
}

// Pick near-black/white text by actual WCAG contrast against background,
// putting the crossover at its correct ~0.18 luminance (a prior 0.42
// threshold misclassified mid-bright chips as dark, giving unreadable white text).
export function readableTextColor(background: string): string {
  if (!hexToRgb(background)) return LIGHT_TEXT;
  const bg = relativeLuminance(background);
  return contrastRatio(relativeLuminance(DARK_TEXT), bg) >=
    contrastRatio(relativeLuminance(LIGHT_TEXT), bg)
    ? DARK_TEXT
    : LIGHT_TEXT;
}

// Resolve a named preset (falling back to Mocha) and layer sparse overrides.
export function resolveUiThemeColors(appearance: AppearanceConfig): ResolvedUiColors {
  const t = CHROME_THEMES[appearance.ui_theme] ?? CHROME_THEMES.Mocha;
  const resolved: ResolvedUiColors = {
    bg_deep: t.bgDeep,
    bg_bar: t.bgBar,
    bg_surface: t.bgSurface,
    bg_main: t.bgMain,
    border: t.border,
    control_surface: t.controlSurface,
    text_primary: t.textPrimary,
    text_secondary: t.textSecondary,
    text_muted: t.textMuted,
    text_dim: t.textDim,
    accent_primary: t.accentPrimary,
    accent_selected: t.accentSelected,
    hover_bg: t.hoverBg,
    hover_text: t.hoverText,
    status_waiting: t.statusWaiting,
    status_info: t.statusInfo,
    status_favorite: t.statusFavorite,
    status_error: t.statusError,
    status_inactive: t.statusInactive,
    role_user: t.roleUser,
    role_assistant: t.roleAssistant,
    role_thinking: t.roleThinking,
    role_system: t.roleSystem,
    tool_edit: t.toolEdit,
  };
  for (const key of UI_COLOR_KEYS) {
    const override = normalizeHexColor(appearance.ui_colors[key]);
    if (override) resolved[key] = override;
  }
  return resolved;
}

// Push the resolved theme onto :root CSS custom properties plus body
// background/text; components read via var(--ui-*)/var(--chrome-*).
export function applyAppearanceTheme(appearance: AppearanceConfig): void {
  const theme = resolveUiThemeColors(appearance);
  const s = document.documentElement.style;
  s.setProperty("--chrome-bg-deep", theme.bg_deep);
  s.setProperty("--chrome-bg-bar", theme.bg_bar);
  s.setProperty("--chrome-bg-surface", theme.bg_surface);
  s.setProperty("--chrome-border", theme.border);
  s.setProperty("--chrome-bg-main", theme.bg_main);
  s.setProperty("--ui-control-surface", theme.control_surface);
  s.setProperty("--ui-text-primary", theme.text_primary);
  s.setProperty("--ui-text-secondary", theme.text_secondary);
  s.setProperty("--ui-text-muted", theme.text_muted);
  s.setProperty("--ui-text-dim", theme.text_dim);
  s.setProperty("--ui-accent-primary", theme.accent_primary);
  s.setProperty("--ui-accent-selected", theme.accent_selected);
  s.setProperty("--ui-hover-bg", theme.hover_bg);
  s.setProperty("--ui-hover-text", theme.hover_text);
  s.setProperty("--ui-status-waiting", theme.status_waiting);
  s.setProperty("--ui-status-info", theme.status_info);
  s.setProperty("--ui-status-favorite", theme.status_favorite);
  s.setProperty("--ui-status-error", theme.status_error);
  s.setProperty("--ui-status-inactive", theme.status_inactive);
  s.setProperty("--ui-role-user", theme.role_user);
  s.setProperty("--ui-role-assistant", theme.role_assistant);
  s.setProperty("--ui-role-thinking", theme.role_thinking);
  s.setProperty("--ui-role-system", theme.role_system);
  s.setProperty("--ui-tool-edit", theme.tool_edit);
  // Derived vars (re-computed per theme so tints track the active palette).
  s.setProperty("--ui-selection-bg", colorWithAlpha(theme.text_primary, 0.08));
  s.setProperty("--ui-selected-row-bg", mixColors(theme.accent_selected, theme.bg_main, 0.25));
  s.setProperty("--ui-accent-primary-contrast", readableTextColor(theme.accent_primary));
  s.setProperty("--ui-accent-selected-contrast", readableTextColor(theme.accent_selected));
  s.setProperty("--ui-hover-text-contrast", readableTextColor(theme.hover_bg));
  s.setProperty("--ui-code-bg", mixColors(theme.control_surface, theme.bg_main, 0.72));
  s.setProperty("--ui-code-text", theme.status_favorite);
  s.setProperty("--ui-role-assistant-contrast", readableTextColor(theme.role_assistant));
  s.setProperty("--ui-success-bg", mixColors(theme.status_favorite, theme.bg_main, 0.18));
  s.setProperty("--ui-danger-bg", mixColors(theme.status_error, theme.bg_main, 0.18));
  s.setProperty("--ui-danger-border", mixColors(theme.status_error, theme.bg_main, 0.55));
  s.setProperty("--ui-danger-text", mixColors(theme.status_error, "#ffffff", 0.45));

  document.body.style.background = theme.bg_main;
  document.body.style.color = theme.text_primary;
}
