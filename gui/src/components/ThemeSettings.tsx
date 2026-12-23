import type { CSSProperties } from "react";
import { useThemeStore } from "../stores/theme";
import { CHROME_THEMES } from "../theme/themes";
import { UI_COLOR_SECTIONS, resolveUiThemeColors } from "../theme/uiTheme";

// Inline theme & colors editor; used in SettingsTab and ThemePanel. Changes apply live, persist via the (debounced) theme store.
export function ThemeSettings() {
  const appearance = useThemeStore((s) => s.appearance);
  const setUiTheme = useThemeStore((s) => s.setUiTheme);
  const setUiColor = useThemeStore((s) => s.setUiColor);
  const resolved = resolveUiThemeColors(appearance);

  return (
    <div style={{ overflowY: "auto" }}>
      <div style={sectionLabel}>PRESET</div>
      {(["dark", "light"] as const).map((mode) => (
        <div key={mode} style={{ marginBottom: 14 }}>
          <div style={{ fontSize: 9, letterSpacing: "0.08em", color: "var(--ui-text-dim)", marginBottom: 4 }}>
            {mode.toUpperCase()}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6 }}>
            {Object.entries(CHROME_THEMES)
              .filter(([, t]) => t.mode === mode)
              .map(([name, t]) => {
                const active = appearance.ui_theme === name;
                return (
                  <button
                    key={name}
                    onClick={() => setUiTheme(name)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 6,
                      padding: "6px 8px",
                      borderRadius: 4,
                      fontSize: 11,
                      fontFamily: "inherit",
                      cursor: "pointer",
                      textAlign: "left",
                      background: active ? "var(--ui-accent-primary)" : "var(--ui-control-surface)",
                      color: active ? "var(--ui-accent-primary-contrast)" : "var(--ui-text-secondary)",
                      border: active ? "1px solid var(--ui-accent-primary)" : "1px solid var(--chrome-border)",
                    }}
                  >
                    <span
                      style={{
                        width: 12,
                        height: 12,
                        borderRadius: 3,
                        flexShrink: 0,
                        background: t.bgMain,
                        boxShadow: `inset 0 0 0 2px ${t.accentPrimary}`,
                      }}
                    />
                    {name}
                  </button>
                );
              })}
          </div>
        </div>
      ))}

      <div style={sectionLabel}>CUSTOM COLORS</div>
      {UI_COLOR_SECTIONS.map((section) => (
        <div key={section.title} style={{ marginBottom: 10 }}>
          <div style={{ fontSize: 9, letterSpacing: "0.08em", color: "var(--ui-text-dim)", marginBottom: 4 }}>
            {section.title}
          </div>
          <div style={{ display: "grid", gap: 4 }}>
            {section.fields.map(({ key, label, description }) => {
              const overridden = appearance.ui_colors[key] !== undefined;
              const value = resolved[key];
              return (
                <div
                  key={key}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    padding: "4px 6px",
                    borderRadius: 4,
                    border: "1px solid var(--chrome-border)",
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 11, color: "var(--ui-text-secondary)" }}>{label}</div>
                    <div style={{ fontSize: 9, color: "var(--ui-text-dim)" }}>{description}</div>
                    <div style={{ fontSize: 9, color: "var(--ui-text-dim)", marginTop: 2 }}>
                      {value} · {overridden ? "custom" : "preset"}
                    </div>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                    <input
                      type="color"
                      aria-label={label}
                      value={value}
                      onChange={(e) => setUiColor(key, e.target.value)}
                      style={{
                        width: 30,
                        height: 24,
                        padding: 0,
                        border: "1px solid var(--chrome-border)",
                        borderRadius: 4,
                        background: "transparent",
                        cursor: "pointer",
                      }}
                    />
                    <button
                      onClick={() => setUiColor(key, null)}
                      disabled={!overridden}
                      style={{
                        ...resetBtn,
                        opacity: overridden ? 1 : 0.4,
                        cursor: overridden ? "pointer" : "default",
                      }}
                    >
                      Reset
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

const sectionLabel: CSSProperties = {
  fontSize: 10,
  letterSpacing: "0.1em",
  color: "var(--ui-text-muted)",
  marginBottom: 6,
};

const resetBtn: CSSProperties = {
  background: "var(--ui-control-surface)",
  color: "var(--ui-text-secondary)",
  border: "1px solid var(--chrome-border)",
  borderRadius: 4,
  padding: "3px 8px",
  fontFamily: "var(--ui-mono)",
  fontSize: 10,
};