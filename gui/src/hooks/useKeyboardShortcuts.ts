import { useEffect } from "react";
import { useUiStore } from "../stores/ui";
import { useDomainStore, mostRecentProjectCwd } from "../stores/domain";
import { useSettingsStore } from "../stores/settings";
import { chordMatches } from "../lib/keyboard";

// Global shortcuts (default Cmd/Ctrl+W close tab, +N new chat, +ArrowUp
// toggle overview); chords come from guiKeybindings, falling back to these
// defaults. Cmd/Ctrl+Q is handled by the native macOS Quit menu item instead,
// not here — a capture-phase JS handler calling preventDefault() conflicts
// with WKWebView's performKeyEquivalent:/keyDown: routing. Capture phase so
// it fires even when xterm's hidden textarea has focus; state read via
// getState() so the effect binds once and stays current.
export function useKeyboardShortcuts(): void {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const state = useSettingsStore.getState();
      if (state.isRecordingKeybinding) return;
      const { guiKeybindings } = state;

      if (chordMatches(e, guiKeybindings["gui_close_tab"] ?? "CmdOrCtrl+KeyW")) {
        e.preventDefault();
        const ui = useUiStore.getState();
        if (ui.activeTabId) {
          ui.closeTab(ui.activeTabId);
        }
        return;
      }

      if (chordMatches(e, guiKeybindings["gui_new_chat"] ?? "CmdOrCtrl+KeyN")) {
        e.preventDefault();
        const ui = useUiStore.getState();
        const activeTab = ui.tabs.find((t) => t.id === ui.activeTabId);
        const cwd = activeTab?.cwd ?? mostRecentProjectCwd();
        if (cwd) ui.openNewConversation(cwd);
        return;
      }

      if (chordMatches(e, guiKeybindings["gui_toggle_overview"] ?? "CmdOrCtrl+ArrowUp")) {
        e.preventDefault();
        useUiStore.getState().toggleOverview();
        return;
      }

      if (chordMatches(e, guiKeybindings["gui_toggle_browser"] ?? "CmdOrCtrl+KeyB")) {
        e.preventDefault();
        // The pane is per tab, so with no tab there is nothing to open it on.
        const { activeTabId, toggleBrowser } = useUiStore.getState();
        if (activeTabId) toggleBrowser(activeTabId);
        return;
      }
    };

    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, []);
}
