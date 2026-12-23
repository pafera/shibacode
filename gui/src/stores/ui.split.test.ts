import { beforeEach, describe, expect, it } from "vitest";
import { useUiStore } from "./ui";
import { makePane, paneIds, paneOfTab } from "../lib/layout";

const MAIN = "pane-main";

function reset() {
  useUiStore.setState({
    tabs: [],
    activeTabId: null,
    layout: makePane(MAIN),
    focusedPaneId: MAIN,
    browserTabs: {},
    overviewActive: false,
  });
}

beforeEach(reset);

describe("splitPane", () => {
  it("spawns a new chat in the new section when splitting a conversation", () => {
    useUiStore.getState().openNewConversation("/repo");
    const source = useUiStore.getState().tabs[0];
    useUiStore.getState().splitPane(MAIN, "row");

    const s = useUiStore.getState();
    expect(s.tabs).toHaveLength(2);
    expect(paneIds(s.layout)).toHaveLength(2);
    expect(s.layout.kind).toBe("split");
    if (s.layout.kind !== "split") return;
    expect(s.layout.dir).toBe("row");

    const spawned = s.tabs[1];
    expect(spawned.kind).toBe("conversation");
    expect(spawned.id).not.toBe(source.id);

    const newPane = paneOfTab(s.layout, spawned.id)!;
    expect(newPane.id).not.toBe(MAIN);
    expect(newPane.tabIds).toEqual([spawned.id]);
    // The source section keeps its own tab; nothing is duplicated into it.
    expect(paneOfTab(s.layout, source.id)!.id).toBe(MAIN);
    expect(s.focusedPaneId).toBe(newPane.id);
    expect(s.activeTabId).toBe(spawned.id);
  });

  it("spawns a terminal in the same cwd when splitting a terminal", () => {
    useUiStore.getState().openTerminal("/repo/sub", "conv-1");
    const source = useUiStore.getState().tabs[0];
    useUiStore.getState().splitPane(MAIN, "column");

    const s = useUiStore.getState();
    const spawned = s.tabs[1];
    expect(spawned.kind).toBe("terminal");
    expect(spawned.cwd).toBe("/repo/sub");
    // The sidebar nests the split-off terminal under the same session.
    expect(spawned.parentTabId).toBe(source.parentTabId);
    expect(s.layout.kind === "split" && s.layout.dir).toBe("column");
  });

  it("refuses to split a settings tab", () => {
    useUiStore.getState().openSettings("/repo");
    useUiStore.getState().splitPane(MAIN, "row");
    const s = useUiStore.getState();
    expect(s.tabs).toHaveLength(1);
    expect(paneIds(s.layout)).toHaveLength(1);
  });

  it("splits the section that was asked for, not the focused one", () => {
    useUiStore.getState().openNewConversation("/repo");
    useUiStore.getState().splitPane(MAIN, "row");
    const right = useUiStore.getState().focusedPaneId;
    // Focus is on the right section now; splitting the left one must not
    // require focusing it first.
    useUiStore.getState().splitPane(MAIN, "column");
    const s = useUiStore.getState();
    expect(paneIds(s.layout)).toHaveLength(3);
    expect(paneOfTab(s.layout, s.tabs[0].id)!.id).toBe(MAIN);
    expect(s.focusedPaneId).not.toBe(right);
  });
});

describe("moveTabToPane", () => {
  it("moves a tab between sections and focuses the destination", () => {
    useUiStore.getState().openNewConversation("/repo");
    const first = useUiStore.getState().tabs[0];
    useUiStore.getState().splitPane(MAIN, "row");
    const right = useUiStore.getState().focusedPaneId;
    useUiStore.getState().openTerminal("/repo");

    useUiStore.getState().moveTabToPane(first.id, right, 0);

    const s = useUiStore.getState();
    expect(paneOfTab(s.layout, first.id)!.id).toBe(right);
    expect(paneOfTab(s.layout, first.id)!.tabIds[0]).toBe(first.id);
    expect(s.focusedPaneId).toBe(right);
    expect(s.activeTabId).toBe(first.id);
  });

  it("reorders within a section without touching the split", () => {
    useUiStore.getState().openNewConversation("/repo");
    useUiStore.getState().openNewConversation("/repo");
    const [a, b] = useUiStore.getState().tabs;
    useUiStore.getState().moveTabToPane(b.id, MAIN, 0);

    const s = useUiStore.getState();
    expect(paneOfTab(s.layout, a.id)!.tabIds).toEqual([b.id, a.id]);
    expect(paneIds(s.layout)).toEqual([MAIN]);
  });

  it("drops the section a tab was dragged out of, undoing that split", () => {
    useUiStore.getState().openNewConversation("/repo");
    const source = useUiStore.getState().tabs[0];
    useUiStore.getState().splitPane(MAIN, "row");
    const right = useUiStore.getState().focusedPaneId;
    const dragged = useUiStore.getState().tabs[1];

    // The right section's only tab moves back to the left one.
    useUiStore.getState().moveTabToPane(dragged.id, MAIN);

    const s = useUiStore.getState();
    expect(paneIds(s.layout)).toEqual([MAIN]);
    expect(s.layout.kind).toBe("pane");
    expect(paneOfTab(s.layout, dragged.id)!.tabIds).toEqual([source.id, dragged.id]);
    expect(s.focusedPaneId).toBe(MAIN);
    expect(right).not.toBe(MAIN);
  });
});

describe("closeTab", () => {
  it("collapses the split when the last tab leaves a section", () => {
    useUiStore.getState().openNewConversation("/repo");
    useUiStore.getState().splitPane(MAIN, "row");
    const right = useUiStore.getState().focusedPaneId;
    const spawned = useUiStore.getState().tabs[1];

    useUiStore.getState().closeTab(spawned.id);

    const s = useUiStore.getState();
    expect(paneIds(s.layout)).toEqual([MAIN]);
    expect(s.layout.kind).toBe("pane");
    expect(s.tabs).toHaveLength(1);
    expect(s.focusedPaneId).toBe(MAIN);
    expect(s.activeTabId).toBe(s.tabs[0].id);
    expect(right).not.toBe(MAIN);
  });

  it("keeps the surviving section's own tab active when a background section closes", () => {
    useUiStore.getState().openNewConversation("/repo");
    const left = useUiStore.getState().tabs[0];
    useUiStore.getState().splitPane(MAIN, "row");
    const spawned = useUiStore.getState().tabs[1];

    // Focus is the new section; close the background one's only tab.
    useUiStore.getState().closeTab(left.id);

    const s = useUiStore.getState();
    expect(s.tabs.map((t) => t.id)).toEqual([spawned.id]);
    expect(paneIds(s.layout)).toHaveLength(1);
    expect(s.activeTabId).toBe(spawned.id);
    expect(paneOfTab(s.layout, spawned.id)!.activeTabId).toBe(spawned.id);
  });

  it("leaves one empty pane when the very last tab closes", () => {
    useUiStore.getState().openNewConversation("/repo");
    useUiStore.getState().closeTab(useUiStore.getState().tabs[0].id);
    const s = useUiStore.getState();
    expect(s.tabs).toEqual([]);
    expect(paneIds(s.layout)).toEqual([MAIN]);
    expect(s.activeTabId).toBeNull();
  });
});

describe("setSplitRatio", () => {
  it("clamps a divider drag to the usable range", () => {
    useUiStore.getState().openNewConversation("/repo");
    useUiStore.getState().splitPane(MAIN, "row");
    const s = useUiStore.getState();
    if (s.layout.kind !== "split") throw new Error("expected a split");
    const splitId = s.layout.id;

    useUiStore.getState().setSplitRatio(splitId, 0.97);
    let after = useUiStore.getState().layout;
    expect(after.kind === "split" && after.ratio).toBe(0.85);

    useUiStore.getState().setSplitRatio(splitId, -3);
    after = useUiStore.getState().layout;
    expect(after.kind === "split" && after.ratio).toBe(0.15);
  });
});

describe("openTerminal", () => {
  it("names the tab after the cwd's folder, not the whole Windows path", () => {
    useUiStore.getState().openTerminal("C:/Users/ada/my project");
    const tab = useUiStore.getState().tabs[0];
    expect(tab.title).toBe("my project");
  });
});
