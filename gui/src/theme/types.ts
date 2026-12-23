// Chrome (UI) theme slot model, adapted from shibaterm: a preset resolves to
// these slots, sparse user overrides layer on top, result -> CSS custom props.

export type UiColorKey =
  | "bg_deep"
  | "bg_bar"
  | "bg_surface"
  | "bg_main"
  | "border"
  | "control_surface"
  | "text_primary"
  | "text_secondary"
  | "text_muted"
  | "text_dim"
  | "accent_primary"
  | "accent_selected"
  | "hover_bg"
  | "hover_text"
  | "status_waiting"
  | "status_info"
  | "status_favorite"
  | "status_error"
  | "status_inactive"
  // Per-output-type roles + one tool hue, coloring the conversation stream
  // distinctly per type, mirroring the TUI's per-type/per-tool coloring.
  | "role_user"
  | "role_assistant"
  | "role_thinking"
  | "role_system"
  | "tool_edit";

export const UI_COLOR_KEYS: UiColorKey[] = [
  "bg_deep",
  "bg_bar",
  "bg_surface",
  "bg_main",
  "border",
  "control_surface",
  "text_primary",
  "text_secondary",
  "text_muted",
  "text_dim",
  "accent_primary",
  "accent_selected",
  "hover_bg",
  "hover_text",
  "status_waiting",
  "status_info",
  "status_favorite",
  "status_error",
  "status_inactive",
  "role_user",
  "role_assistant",
  "role_thinking",
  "role_system",
  "tool_edit",
];

// Sparse per-slot overrides (only customized slots); persisted as `ui_colors`.
export type UiColorOverrides = Partial<Record<UiColorKey, string>>;

export interface AppearanceConfig {
  ui_theme: string; // key of CHROME_THEMES
  ui_colors: UiColorOverrides;
}

// Default: "Mocha" preset reproduces the pre-theme hardcoded hexes 1:1.
export const DEFAULT_APPEARANCE: AppearanceConfig = {
  ui_theme: "Mocha",
  ui_colors: {},
};
