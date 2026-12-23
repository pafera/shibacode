import { useSettingsStore } from "../stores/settings";
import { useEffect, useMemo, useState } from "react";
import { ThemeSettings } from "./ThemeSettings";
import SoundSettings from "./SoundSettings";
import InstructionFilesSettings from "./InstructionFilesSettings";
import KeybindingsSettings from "./KeybindingsSettings";
import SessionManagementSettings from "./SessionManagementSettings";

const SECTION_STYLE: React.CSSProperties = {
  marginBottom: 20,
};

const SECTION_LABEL: React.CSSProperties = {
  fontSize: 10,
  letterSpacing: "0.1em",
  color: "var(--ui-text-muted)",
  marginBottom: 6,
};

const INPUT_STYLE: React.CSSProperties = {
  width: "100%",
  background: "var(--ui-hover-bg)",
  border: "none",
  borderRadius: 3,
  padding: "3px 6px",
  color: "var(--ui-hover-text-contrast)",
  fontSize: 11,
  outline: "none",
  boxSizing: "border-box",
};

/// The section roster: label plus the words a person might search for it by.
///
/// One table rather than props at each call site, so the search box and the
/// sections it filters cannot list different things — the failure mode of a
/// filter written twice is a section that quietly stops being findable.
const SECTIONS = {
  zoom: { label: "ZOOM", keywords: "zoom scale interface size percent" },
  ui_font: { label: "UI FONT", keywords: "font typeface family interface" },
  terminal_font: { label: "TERMINAL FONT", keywords: "terminal font monospace typeface console" },
  ui_font_size: { label: "UI FONT SIZE", keywords: "font size text interface points" },
  terminal_font_size: { label: "TERMINAL FONT SIZE", keywords: "terminal font size text console points" },
  copy_on_select: { label: "COPY ON SELECT", keywords: "copy clipboard selection mouse drag terminal transcript" },
  thinking: { label: "THINKING", keywords: "thinking reasoning chain of thought" },
  hotkeys: { label: "HOTKEYS", keywords: "hotkeys keybindings shortcuts keys bindings" },
  sound: { label: "SOUND", keywords: "sound audio notification chime volume voice" },
  extra_instruction_files: { label: "EXTRA INSTRUCTION FILES", keywords: "instructions context agents claude md files project" },
  session_management: { label: "SESSION MANAGEMENT", keywords: "sessions projects delete history storage conversations" },
  theme_and_colors: { label: "THEME & COLORS", keywords: "theme colors colours palette dark light appearance" },
} as const;

type SectionId = keyof typeof SECTIONS;

const SEARCH_STYLE: React.CSSProperties = {
  ...INPUT_STYLE,
  fontFamily: "inherit",
  fontSize: 12,
  padding: "5px 8px",
  marginBottom: 16,
};

/// One labelled settings section, shown only when it matches the search box.
///
/// US-5: the tab was twelve fixed sections in a fixed order with no way to
/// find one, and eight more settings surfaces reachable only from elsewhere in
/// the app. `keywords` is what makes the box answer the question people
/// actually ask — "where do I turn off the chime?" reaches SOUND, not the
/// section literally spelled "sound" — since a label alone matches only
/// someone who already knows what the setting is called.
function Section({
  id,
  query,
  children,
}: {
  id: SectionId;
  query: string;
  children: React.ReactNode;
}) {
  const { label, keywords } = SECTIONS[id];
  if (!sectionMatches(label, keywords, query)) return null;
  return (
    <div style={SECTION_STYLE}>
      <div style={SECTION_LABEL}>{label}</div>
      {children}
    </div>
  );
}

/// Whether one section survives `query`. Every whitespace-separated term must
/// match somewhere (AND, not OR) so a second word narrows rather than widens,
/// and an empty query matches everything.
///
/// Exported for the unit test: the filter is the whole feature, and it is the
/// part that can be wrong without looking wrong.
export function sectionMatches(label: string, keywords: string, query: string): boolean {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const haystack = `${label} ${keywords}`.toLowerCase();
  return terms.every((t) => haystack.includes(t));
}

/// Full-height scrollable settings tab pane with zoom, font, theme, and tools sections.
export default function SettingsTab({ cwd = "" }: { cwd?: string }) {
  // Selector subscriptions (not a whole-store destructure) so a store
  // change only re-renders this tab when a field it actually reads changed.
  const uiScalePercent = useSettingsStore((s) => s.uiScalePercent);
  const setUiScale = useSettingsStore((s) => s.setUiScale);
  const uiFont = useSettingsStore((s) => s.uiFont);
  const setUiFont = useSettingsStore((s) => s.setUiFont);
  const terminalFont = useSettingsStore((s) => s.terminalFont);
  const setTerminalFont = useSettingsStore((s) => s.setTerminalFont);
  const showThinking = useSettingsStore((s) => s.showThinking);
  const setShowThinking = useSettingsStore((s) => s.setShowThinking);
  const availableFonts = useSettingsStore((s) => s.availableFonts);
  const availableMonospaceFonts = useSettingsStore((s) => s.availableMonospaceFonts);
  const uiFontSize = useSettingsStore((s) => s.uiFontSize);
  const setUiFontSize = useSettingsStore((s) => s.setUiFontSize);
  const terminalFontSize = useSettingsStore((s) => s.terminalFontSize);
  const setTerminalFontSize = useSettingsStore((s) => s.setTerminalFontSize);
  const copyOnSelect = useSettingsStore((s) => s.copyOnSelect);
  const setCopyOnSelect = useSettingsStore((s) => s.setCopyOnSelect);

  const [query, setQuery] = useState("");

  useEffect(() => { useSettingsStore.getState().loadFromBackend(cwd); }, [cwd]);

  const matchCount = useMemo(
    () => Object.values(SECTIONS).filter((s) => sectionMatches(s.label, s.keywords, query)).length,
    [query],
  );

  return (
    <div
      style={{
        flex: 1,
        display: "flex",
        flexDirection: "column",
        overflowY: "auto",
        padding: "12px 16px",
        fontFamily: "var(--ui-mono)",
        minHeight: 0,
      }}
    >
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search settings…"
        aria-label="Search settings"
        style={SEARCH_STYLE}
      />

      <Section id="zoom" query={query}>
        <div style={{ fontSize: 11, color: "var(--ui-text-secondary)", marginBottom: 8 }}>
          {uiScalePercent}%
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {[60, 80, 100, 120, 140, 160, 180, 200].map((pct) => (
            <button
              key={pct}
              onClick={() => setUiScale(pct)}
              style={{
                padding: "6px 10px",
                borderRadius: 4,
                fontSize: 11,
                fontFamily: "inherit",
                cursor: "pointer",
                background:
                  uiScalePercent === pct
                    ? "var(--ui-accent-primary)"
                    : "var(--ui-control-surface)",
                color:
                  uiScalePercent === pct
                    ? "var(--ui-accent-primary-contrast)"
                    : "var(--ui-text-secondary)",
                border:
                  uiScalePercent === pct
                    ? "1px solid var(--ui-accent-primary)"
                    : "1px solid var(--chrome-border)",
              }}
            >
              {pct}%
            </button>
          ))}
        </div>
      </Section>

      <Section id="ui_font" query={query}>
        <select
          value={uiFont}
          onChange={(e) => setUiFont(e.target.value)}
          style={{ ...INPUT_STYLE, appearance: "auto" }}
          aria-label="UI font"
        >
          <option value="">System default</option>
          {availableFonts.map((f) => (
            <option key={f} value={f}>{f}</option>
          ))}
        </select>
      </Section>

      <Section id="terminal_font" query={query}>
        <select
          value={terminalFont}
          onChange={(e) => setTerminalFont(e.target.value)}
          style={{ ...INPUT_STYLE, appearance: "auto" }}
          aria-label="Terminal font"
        >
          <option value="">System default</option>
          {availableMonospaceFonts.map((f) => (
            <option key={f} value={f}>{f}</option>
          ))}
        </select>
      </Section>

      <Section id="ui_font_size" query={query}>
        <div style={{ fontSize: 11, color: "var(--ui-text-secondary)", marginBottom: 8 }}>
          {uiFontSize}px
        </div>
        <select
          value={uiFontSize}
          onChange={(e) => setUiFontSize(Number(e.target.value))}
          style={{ ...INPUT_STYLE, appearance: "auto" }}
          aria-label="UI font size"
        >
          <option value={13}>Default (13px)</option>
          {Array.from({ length: 21 }, (_, i) => i + 8).map((n) => (
            <option key={n} value={n}>{n}px</option>
          ))}
        </select>
      </Section>

      <Section id="terminal_font_size" query={query}>
        <div style={{ fontSize: 11, color: "var(--ui-text-secondary)", marginBottom: 8 }}>
          {terminalFontSize}px
        </div>
        <select
          value={terminalFontSize}
          onChange={(e) => setTerminalFontSize(Number(e.target.value))}
          style={{ ...INPUT_STYLE, appearance: "auto" }}
          aria-label="Terminal font size"
        >
          <option value={13}>Default (13px)</option>
          {Array.from({ length: 21 }, (_, i) => i + 8).map((n) => (
            <option key={n} value={n}>{n}px</option>
          ))}
        </select>
      </Section>

      <Section id="copy_on_select" query={query}>
        <label
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            fontSize: 11,
            color: "var(--ui-text-secondary)",
            cursor: "pointer",
          }}
        >
          <input
            type="checkbox"
            checked={copyOnSelect}
            onChange={(e) => setCopyOnSelect(e.target.checked)}
          />
          Automatically copy selected text to the clipboard
        </label>
        <div style={{ fontSize: 10, color: "var(--ui-text-muted)", marginTop: 4 }}>
          Terminal panes and the rest of the UI. Copies when you finish a mouse drag, double-click, or keyboard selection; text fields are excluded.
        </div>
      </Section>

      <Section id="thinking" query={query}>
        <label
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            fontSize: 11,
            color: "var(--ui-text-secondary)",
            cursor: "pointer",
          }}
        >
          <input
            type="checkbox"
            checked={showThinking}
            onChange={(e) => setShowThinking(e.target.checked)}
          />
          Show chain-of-thought
        </label>
      </Section>

      <Section id="hotkeys" query={query}>
        <KeybindingsSettings />
      </Section>

      <Section id="sound" query={query}>
        <SoundSettings cwd={cwd} />
      </Section>

      <Section id="extra_instruction_files" query={query}>
        <InstructionFilesSettings cwd={cwd} />
      </Section>

      <Section id="session_management" query={query}>
        <SessionManagementSettings />
      </Section>

      <Section id="theme_and_colors" query={query}>
        <ThemeSettings />
      </Section>

      {matchCount === 0 && (
        <div style={{ fontSize: 11, color: "var(--ui-text-muted)" }}>
          No settings match “{query}”. Some settings live outside this tab —
          providers and models in the provider panel, permissions and tools in
          their own modals.
        </div>
      )}
    </div>
  );
}