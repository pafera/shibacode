import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));

import { useUiStore } from "./ui";
import { makePane } from "../lib/layout";

// A chat started with "New chat" only ever records its session
// *id* (setTabSessionId); `openConversation` dedupes on `sessionPath`, so
// reopening that session from Recent Sessions opens a second tab whose
// open_session then fails on the lock the first tab holds.
describe("openConversation dedupe", () => {
  beforeEach(() => {
    useUiStore.setState({
      tabs: [],
      activeTabId: null,
      layout: makePane("pane-main"),
      focusedPaneId: "pane-main",
      overviewActive: false,
      browserTabs: {},
    });
  });

  it("reopening a new chat's session from the recent list focuses its tab", () => {
    const ui = useUiStore.getState();
    ui.openNewConversation("/proj");
    const chat = useUiStore.getState().tabs[0];
    useUiStore.getState().setTabSessionId(chat.id, "abc-123");

    useUiStore.getState().openConversation(
      {
        id: "abc-123",
        path: "/data/sessions/abc-123.json",
        cwd: "/proj",
        first_user_preview: "hello",
      } as never,
      "/proj",
    );

    const s = useUiStore.getState();
    expect(s.tabs.map((t) => t.id)).toEqual([chat.id]);
    expect(s.activeTabId).toBe(chat.id);
  });
});
