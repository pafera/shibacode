import { useState, useEffect, useCallback } from "react";
import { useSettingsStore } from "../stores/settings";
import { chordMatches, formatChord } from "../lib/keyboard";
import { hostOS } from "../lib/platform";
import { isNativeHost } from "../host/webview";

const DEFAULT_BINDINGS: Record<string, { label: string; defaultChord: string }> = {
  gui_new_chat: { label: "New Chat", defaultChord: "CmdOrCtrl+KeyN" },
  gui_close_tab: { label: "Close Tab", defaultChord: "CmdOrCtrl+KeyW" },
  gui_open_terminal: { label: "Open Terminal", defaultChord: "CmdOrCtrl+KeyT" },
  gui_toggle_overview: { label: "Tab Overview", defaultChord: "CmdOrCtrl+ArrowUp" },
  gui_toggle_browser: { label: "Browser Pane", defaultChord: "CmdOrCtrl+KeyB" },
  gui_open_settings: { label: "Open Settings", defaultChord: "" },
  gui_toggle_sidebar: { label: "Toggle Sidebar", defaultChord: "" },
  gui_next_tab: { label: "Next Tab", defaultChord: "" },
  gui_prev_tab: { label: "Previous Tab", defaultChord: "" },
  gui_focus_input: { label: "Focus Input", defaultChord: "" },
  gui_history_search: { label: "History Search", defaultChord: "" },
  gui_prompts: { label: "Prompts", defaultChord: "" },
  gui_tools: { label: "Tools Modal", defaultChord: "" },
  gui_errors: { label: "Errors", defaultChord: "" },
  gui_file_browser: { label: "File Browser", defaultChord: "" },
  gui_branch_panel: { label: "Branch Panel", defaultChord: "" },
  gui_mcp_panel: { label: "MCP Panel", defaultChord: "" },
  gui_lsp_panel: { label: "LSP Panel", defaultChord: "" },
  gui_provider_panel: { label: "Provider Panel", defaultChord: "" },
  gui_trusted_dirs: { label: "Trusted Dirs", defaultChord: "" },
  gui_cancel_turn: { label: "Cancel Turn", defaultChord: "" },
  gui_quit: { label: "Quit", defaultChord: "CmdOrCtrl+KeyQ" },
  gui_zoom_in: { label: "Zoom In", defaultChord: "" },
  gui_zoom_out: { label: "Zoom Out", defaultChord: "" },
  gui_zoom_reset: { label: "Reset Zoom", defaultChord: "" },
};

const TABLE_STYLE: React.CSSProperties = {
  width: "100%",
  borderCollapse: "collapse",
  fontSize: 11,
  fontFamily: "var(--ui-mono)",
};

const TH_STYLE: React.CSSProperties = {
  textAlign: "left",
  padding: "4px 8px",
  borderBottom: "1px solid var(--chrome-border)",
  color: "var(--ui-text-muted)",
  fontSize: 10,
  letterSpacing: "0.1em",
};

const TD_STYLE: React.CSSProperties = {
  padding: "4px 8px",
  borderBottom: "1px solid var(--chrome-border)",
  color: "var(--ui-text-secondary)",
  cursor: "pointer",
};

const CHORD_STYLE: React.CSSProperties = {
  color: "var(--ui-accent-primary)",
  fontWeight: 600,
};

const EMPTY_CHORD_STYLE: React.CSSProperties = {
  color: "var(--ui-text-muted)",
  fontStyle: "italic",
};

const RECORDING_STYLE: React.CSSProperties = {
  ...TD_STYLE,
  background: "var(--ui-accent-primary)",
  color: "#fff",
  fontWeight: 700,
};

/// The `(default)` / `(yours)` suffix on the chord.
const MARKER_STYLE: React.CSSProperties = {
  fontSize: 10,
  color: "var(--ui-text-muted)",
  fontWeight: 400,
};

/// Per-row reset, shown only on a row the user set.
const ROW_RESET_STYLE: React.CSSProperties = {
  marginLeft: 8,
  padding: "1px 6px",
  borderRadius: 3,
  fontSize: 9,
  fontFamily: "inherit",
  cursor: "pointer",
  background: "var(--ui-control-surface)",
  color: "var(--ui-text-muted)",
  border: "1px solid var(--chrome-border)",
};

const ERROR_STYLE: React.CSSProperties = {
  fontSize: 10,
  color: "#e74c3c",
  marginTop: 4,
};

/** Footnote under the table: a limitation worth knowing, not an error. */
const NOTE_STYLE: React.CSSProperties = {
  fontSize: 10,
  color: "var(--ui-text-muted)",
  marginTop: 6,
  whiteSpace: "normal",
};

const RESET_BUTTON_STYLE: React.CSSProperties = {
  marginTop: 8,
  padding: "4px 10px",
  borderRadius: 3,
  fontSize: 10,
  fontFamily: "inherit",
  cursor: "pointer",
  background: "var(--ui-control-surface)",
  color: "var(--ui-text-secondary)",
  border: "1px solid var(--chrome-border)",
};

export default function KeybindingsSettings() {
  const guiKeybindings = useSettingsStore((s) => s.guiKeybindings);
  const setGuiKeybinding = useSettingsStore((s) => s.setGuiKeybinding);
  const setIsRecordingKeybinding = useSettingsStore((s) => s.setIsRecordingKeybinding);
  const [recordingAction, setRecordingAction] = useState<string | null>(null);
  const [duplicateError, setDuplicateError] = useState<string | null>(null);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (!recordingAction) return;
      e.preventDefault();
      e.stopPropagation();

      if (e.code === "Escape") {
        setRecordingAction(null);
        setDuplicateError(null);
        return;
      }

      // Ignore modifier-only presses
      if (["ShiftLeft", "ShiftRight", "ControlLeft", "ControlRight", "AltLeft", "AltRight", "MetaLeft", "MetaRight"].includes(e.code)) {
        return;
      }

      const mod = e.metaKey || e.ctrlKey ? "CmdOrCtrl+" : "";
      const chord = `${mod}${e.code}`;

      // Reject if already assigned to another action
      for (const [action, binding] of Object.entries(DEFAULT_BINDINGS)) {
        if (action === recordingAction) continue;
        const currentChord = guiKeybindings[action] || binding.defaultChord;
        if (currentChord && currentChord === chord) {
          setDuplicateError(`"${chord}" is already assigned to "${binding.label}"`);
          return;
        }
      }

      setDuplicateError(null);
      setGuiKeybinding(recordingAction, chord);
      setRecordingAction(null);
    },
    [recordingAction, guiKeybindings, setGuiKeybinding, setIsRecordingKeybinding],
  );

  // Pause global shortcut hooks while recording.
  useEffect(() => {
    if (recordingAction) {
      setIsRecordingKeybinding(true);
      document.addEventListener("keydown", handleKeyDown, true);
      return () => {
        setIsRecordingKeybinding(false);
        document.removeEventListener("keydown", handleKeyDown, true);
      };
    }
  }, [recordingAction, handleKeyDown, setIsRecordingKeybinding]);

  const startRecording = (actionKey: string) => {
    setDuplicateError(null);
    setRecordingAction(actionKey);
  };

  const resetAll = () => {
    for (const actionKey of Object.keys(DEFAULT_BINDINGS)) {
      setGuiKeybinding(actionKey, "");
    }
  };

  const entries = Object.entries(DEFAULT_BINDINGS);

  return (
    <div>
      <table style={TABLE_STYLE}>
        <thead>
          <tr>
            <th style={TH_STYLE}>ACTION</th>
            <th style={TH_STYLE}>CHORD</th>
          </tr>
        </thead>
        <tbody>
          {entries.map(([actionKey, { label }]) => {
            const isRecording = recordingAction === actionKey;
            // An entry in the map is a chord the user set; the built-in default
            // is the fallback, and `(default)` says which one is on screen.
            const userChord = guiKeybindings[actionKey];
            const chord = userChord || DEFAULT_BINDINGS[actionKey]?.defaultChord || "";
            // Quit is the native app menu's Cmd+Q on macOS. Windows has no
            // Ctrl+Q — the terminal pane needs that key — so the row names
            // Alt+F4 and is not rebindable there.
            const quitNotMac = actionKey === "gui_quit" && hostOS() !== "mac";
            const displayChord = quitNotMac
              ? "Alt+F4"
              : chord
                ? formatChord(chord)
                : "— (click to set)";
            const marker = quitNotMac ? "" : userChord ? "yours" : chord ? "default" : "";

            return (
              <tr
                key={actionKey}
                onClick={() => !isRecording && !quitNotMac && startRecording(actionKey)}
                style={isRecording ? { background: "var(--ui-accent-primary)", color: "#fff" } : undefined}
              >
                <td style={isRecording ? { ...TD_STYLE, background: "var(--ui-accent-primary)", color: "#fff" } : TD_STYLE}>
                  {label}
                </td>
                <td style={isRecording ? { ...TD_STYLE, background: "var(--ui-accent-primary)", color: "#fff", fontWeight: 700 } : (chord ? { ...TD_STYLE, ...CHORD_STYLE } : { ...TD_STYLE, ...EMPTY_CHORD_STYLE })}>
                  {isRecording ? "Press a key..." : displayChord}
                  {!isRecording && marker && (
                    <span style={MARKER_STYLE}> ({marker})</span>
                  )}
                  {!isRecording && userChord && !quitNotMac && (
                    <button
                      style={ROW_RESET_STYLE}
                      aria-label={`Reset ${label} to its default`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setGuiKeybinding(actionKey, "");
                      }}
                    >
                      reset
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {duplicateError && <div style={ERROR_STYLE}>{duplicateError}</div>}
      {!isNativeHost() && hostOS() !== "mac" && (
        <div style={NOTE_STYLE}>
          Ctrl+W, Ctrl+N and Ctrl+T are taken by the browser; use the native
          window (`shibacode --gui`) or rebind them.
        </div>
      )}
      <button onClick={resetAll} style={RESET_BUTTON_STYLE}>
        Reset to defaults
      </button>
    </div>
  );
}
