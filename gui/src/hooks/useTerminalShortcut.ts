import { useEffect } from "react";
import { useUiStore } from "../stores/ui";
import { useDomainStore, mostRecentProjectCwd } from "../stores/domain";
import { useSettingsStore } from "../stores/settings";
import { chordMatches } from "../lib/keyboard";

// Global Cmd/Ctrl+T: open a terminal tab for the active tab's cwd, falling
// back to the most recent project's cwd, else no-op. Chord comes from
// guiKeybindings (default "CmdOrCtrl+KeyT"). Capture phase so it fires even
// when xterm's hidden textarea has focus; state read via getState() so the
// effect binds once and stays current.
export function useTerminalShortcut(): void {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const state = useSettingsStore.getState();
      if (state.isRecordingKeybinding) return;
      const { guiKeybindings } = state;

      if (chordMatches(e, guiKeybindings["gui_open_terminal"] ?? "CmdOrCtrl+KeyT")) {
        e.preventDefault();

        const ui = useUiStore.getState();
        const activeTab = ui.tabs.find((t) => t.id === ui.activeTabId);
        const cwd = activeTab?.cwd ?? mostRecentProjectCwd();
        // Opened from a session → hang it under that session in the sidebar; a
        // terminal opened from another terminal inherits the same parent.
        const parent =
          activeTab?.kind === "conversation" ? activeTab.id : activeTab?.parentTabId;
        if (cwd) ui.openTerminal(cwd, parent);
      }
    };

    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, []);
}
