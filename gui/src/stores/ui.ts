import { create } from "zustand";
import { immer } from "zustand/middleware/immer";
import { open } from "@tauri-apps/plugin-dialog";
import { Tab, SessionInfo } from "../types";
import { makeTabTitle } from "../lib/title";
import { baseName } from "../lib/path";
import {
  LayoutNode,
  PaneNode,
  SplitDir,
  allTabIds,
  clampRatio,
  findPane,
  firstPaneId,
  makePane,
  mapPanes,
  paneIds,
  paneOfTab,
  removePane,
  replacePane,
  siblingPaneId,
} from "../lib/layout";


export interface UiState {
  tabs: Tab[];
  activeTabId: string | null;
  // Split-pane tree over `tabs`: a pane's `tabIds` is the membership *and* the
  // order its tab bar renders, while `tabs` stays the flat list every other
  // surface reads. A pane is dropped — collapsing its parent split into the
  // sibling — once its last tab leaves, so the tree always holds >= 1 pane.
  layout: LayoutNode;
  // The pane that owns keyboard focus and the tab bar's active-tab colour.
  // `activeTabId` mirrors this pane's active tab; it is never a second truth.
  focusedPaneId: string;
  // True while the tab Overview overlay is open (tab panes stay mounted
  // underneath; see App.tsx). Any action that changes activeTabId also closes it.
  overviewActive: boolean;
  openConversation(session: SessionInfo, projectCwd: string): void;
  openNewConversation(cwd: string): void;
  openNewProject(): Promise<void>;
  openTerminal(cwd: string, parentTabId?: string): void;
  openSettings(cwd?: string): void;
  setActive(id: string): void;
  closeTab(id: string): void;
  /** Split `paneId` along `dir`. The new section spawns a fresh tab of the
   *  source pane's kind — a new chat, or a new terminal in the same cwd. */
  splitPane(paneId: string, dir: SplitDir): void;
  /** Move a tab into another section at `index` (default: the end). The source
   *  section is dropped when that was its last tab. */
  moveTabToPane(tabId: string, toPaneId: string, index?: number): void;
  setSplitRatio(splitId: string, ratio: number): void;
  focusPane(paneId: string): void;
  setActiveTabForSession(sessionId: string): void;
  setTabSessionId(tabId: string, sessionId: string): void;
  setTabTitle(id: string, title: string, fullPreview?: string): void;
  openOverview(): void;
  closeOverview(): void;
  toggleOverview(): void;
  // Right-hand browser pane, per tab: a tab id is in `browserTabs` while that
  // tab has the pane open. Each open tab mounts the placeholder its own native
  // child webview is positioned over; the webviews are owned by the host, so this set is the only thing React
  // knows about them. Per tab rather than per app because two tabs browsing at
  // once are two pages, and a tab that never opened one must not have another
  // tab's page composited over it.
  browserTabs: Record<string, true>;
  // The browser panel's edge and size live in the dock store (`stores/dock`),
  // the same class of per-window layout preference as the sidebar width.
  setBrowserOpen(tabId: string, open: boolean): void;
  toggleBrowser(tabId: string): void;
}

const MAIN_PANE_ID = "pane-main";
// Pane/split ids only need to be unique within a session; the counter keeps two
// splits created in the same millisecond from colliding.
let idSeq = 0;
const nextId = (prefix: string) => `${prefix}-${Date.now()}-${++idSeq}`;

/** A fresh tab of `kind`, matching the ids the open* actions have always used.
 *  The counter keeps two tabs created in the same millisecond distinct. */
function makeTab(kind: "conversation" | "terminal", cwd: string, parentTabId?: string): Tab {
  if (kind === "terminal") {
    const tab: Tab = {
      id: `term-${cwd}-${Date.now()}-${++idSeq}`,
      kind: "terminal",
      title: baseName(cwd),
      cwd,
    };
    // Recorded only when there is one: the sidebar hangs the terminal under
    // this session, and an absent key means "opened from the project row".
    if (parentTabId) tab.parentTabId = parentTabId;
    return tab;
  }
  return { id: `chat-${Date.now()}-${++idSeq}`, kind: "conversation", title: "New chat", cwd };
}

/** The pane a newly opened tab lands in: the focused one. */
function targetPane(s: UiState): PaneNode {
  return findPane(s.layout, s.focusedPaneId) ?? findPane(s.layout, firstPaneId(s.layout))!;
}

/** Append a tab to a pane (default: the focused one) and activate it there. */
function placeTab(s: UiState, tabId: string, paneId?: string) {
  const pane = (paneId ? findPane(s.layout, paneId) : null) ?? targetPane(s);
  pane.tabIds.push(tabId);
  pane.activeTabId = tabId;
  s.focusedPaneId = pane.id;
  s.activeTabId = tabId;
}

/** Activate `tabId` wherever it lives, focusing its pane. */
function activateTab(s: UiState, tabId: string) {
  const pane = paneOfTab(s.layout, tabId);
  if (!pane) return;
  pane.activeTabId = tabId;
  s.focusedPaneId = pane.id;
  s.activeTabId = tabId;
}

/** `activeTabId` is the focused pane's active tab — derived, never stored twice. */
function syncActive(s: UiState) {
  if (!findPane(s.layout, s.focusedPaneId)) s.focusedPaneId = firstPaneId(s.layout);
  s.activeTabId = findPane(s.layout, s.focusedPaneId)?.activeTabId ?? null;
}

/**
 * Repair drift between the flat `tabs` list and the layout before an action
 * runs: a tab gone from `tabs` leaves its pane, and a tab in no pane (opened
 * outside an action, or seeded by a test) joins the focused one. Keeps the two
 * structures from ever disagreeing about what exists.
 */
function reconcile(s: UiState) {
  const known = new Set(s.tabs.map((t) => t.id));
  s.layout = mapPanes(s.layout, (pane) => {
    const tabIds = pane.tabIds.filter((id) => known.has(id));
    const active = pane.activeTabId !== null && tabIds.includes(pane.activeTabId)
      ? pane.activeTabId
      : tabIds[tabIds.length - 1] ?? null;
    return { ...pane, tabIds, activeTabId: active };
  });

  const placed = new Set(allTabIds(s.layout));
  const orphans = s.tabs.filter((t) => !placed.has(t.id)).map((t) => t.id);
  if (orphans.length > 0) {
    const pane = targetPane(s);
    pane.tabIds.push(...orphans);
    pane.activeTabId = orphans[orphans.length - 1];
  }

  // An explicitly set global active tab (a test's setState, a restore) wins
  // over a pane's stale choice; in the normal flow the two already agree.
  const owner = s.activeTabId === null ? null : paneOfTab(s.layout, s.activeTabId);
  if (owner) {
    owner.activeTabId = s.activeTabId;
    s.focusedPaneId = owner.id;
  }
  syncActive(s);
}

export const useUiStore = create<UiState>()(
  immer((set) => ({
    tabs: [],
    activeTabId: null,
    layout: makePane(MAIN_PANE_ID),
    focusedPaneId: MAIN_PANE_ID,
    overviewActive: false,

    openConversation: (session: SessionInfo, projectCwd: string) => {
      set((s) => {
        reconcile(s);
        s.overviewActive = false;
        const existing = s.tabs.find((t) => t.kind === "conversation" && (t.sessionPath === session.path || (!!t.sessionId && t.sessionId === session.id)));
        if (existing) {
          activateTab(s, existing.id);
          return;
        }
        const preview = session.first_user_preview ?? session.id;
        const { line1, fullPreview } = makeTabTitle(preview);
        const title = line1;
        const tab: Tab = {
          id: `conv-${session.path}`,
          kind: "conversation",
          title,
          fullPreview,
          cwd: projectCwd,
          sessionPath: session.path,
        };
        s.tabs.push(tab);
        placeTab(s, tab.id);
      });
    },

    openNewConversation: (cwd: string) => {
      set((s) => {
        reconcile(s);
        s.overviewActive = false;
        const tab = makeTab("conversation", cwd);
        s.tabs.push(tab);
        placeTab(s, tab.id);
      });
    },

    openNewProject: async () => {
      try {
        const selected = await open({
          directory: true,
          multiple: false,
        });
        if (selected) {
          useUiStore.getState().openNewConversation(selected);
        }
      } catch {
        // dialog cancelled or failed
      }
    },

    openTerminal: (cwd: string, parentTabId?: string) => {
      set((s) => {
        reconcile(s);
        s.overviewActive = false;
        const tab = makeTab("terminal", cwd, parentTabId);
        s.tabs.push(tab);
        placeTab(s, tab.id);
      });
    },

    openSettings: (cwd?: string) => {
      set((s) => {
        reconcile(s);
        s.overviewActive = false;
        const existing = s.tabs.find((t) => t.kind === "settings");
        if (existing) {
          if (cwd) existing.cwd = cwd;
          activateTab(s, existing.id);
          return;
        }
        const tab: Tab = { id: "settings", kind: "settings", title: "Settings", cwd: cwd ?? "" };
        s.tabs.push(tab);
        placeTab(s, tab.id);
      });
    },

    setActive: (id: string) => {
      set((s) => {
        reconcile(s);
        activateTab(s, id);
        s.overviewActive = false; // land on the tab, not back on the grid
      });
    },

    closeTab: (id: string) => {
      set((s) => {
        reconcile(s);
        const idx = s.tabs.findIndex((t) => t.id === id);
        if (idx === -1) {
          syncActive(s);
          return;
        }
        s.tabs.splice(idx, 1);
        // The pane belongs to the tab; leaving the flag behind would reopen a
        // browser for a tab id a later tab could reuse.
        delete s.browserTabs[id];
        const pane = paneOfTab(s.layout, id);
        if (!pane) {
          syncActive(s);
          return;
        }
        const paneId = pane.id;
        const at = pane.tabIds.indexOf(id);
        pane.tabIds.splice(at, 1);
        if (pane.activeTabId === id) {
          pane.activeTabId = pane.tabIds[at - 1] ?? pane.tabIds[0] ?? null;
        }
        if (pane.tabIds.length === 0 && paneIds(s.layout).length > 1) {
          // Last tab out: the section goes with it and the split is undone.
          const next = siblingPaneId(s.layout, paneId) ?? firstPaneId(s.layout);
          s.layout = removePane(s.layout, paneId) ?? s.layout;
          s.focusedPaneId = next;
        }
        syncActive(s);
      });
    },

    splitPane: (paneId: string, dir: SplitDir) => {
      set((s) => {
        reconcile(s);
        const pane = findPane(s.layout, paneId);
        if (!pane) return;
        const source = s.tabs.find((t) => t.id === pane.activeTabId);
        // Settings is a singleton tab and has no session to spawn a second of.
        if (!source || source.kind === "settings") return;
        const tab = makeTab(source.kind, source.cwd, source.parentTabId);
        s.tabs.push(tab);
        const newPane = makePane(nextId("pane"), [tab.id], tab.id);
        const splitId = nextId("split");
        s.layout = replacePane(s.layout, paneId, (p) => ({
          kind: "split",
          id: splitId,
          dir,
          ratio: 0.5,
          first: p,
          second: newPane,
        }));
        s.focusedPaneId = newPane.id;
        s.activeTabId = tab.id;
        s.overviewActive = false;
      });
    },

    moveTabToPane: (tabId: string, toPaneId: string, index?: number) => {
      set((s) => {
        reconcile(s);
        const from = paneOfTab(s.layout, tabId);
        const to = findPane(s.layout, toPaneId);
        if (!from || !to) return;
        const at = from.tabIds.indexOf(tabId);
        from.tabIds.splice(at, 1);
        if (from.activeTabId === tabId) {
          from.activeTabId = from.tabIds[at - 1] ?? from.tabIds[0] ?? null;
        }
        const insertAt = index === undefined ? to.tabIds.length : Math.max(0, Math.min(index, to.tabIds.length));
        to.tabIds.splice(insertAt, 0, tabId);
        to.activeTabId = tabId;
        s.focusedPaneId = to.id;
        if (from.tabIds.length === 0 && from.id !== to.id && paneIds(s.layout).length > 1) {
          // Emptied by the move: drop the section, as closing its last tab would.
          const next = siblingPaneId(s.layout, from.id) ?? firstPaneId(s.layout);
          s.layout = removePane(s.layout, from.id) ?? s.layout;
          s.focusedPaneId = findPane(s.layout, to.id) ? to.id : next;
        }
        syncActive(s);
      });
    },

    setSplitRatio: (splitId: string, ratio: number) => {
      set((s) => {
        const clamped = clampRatio(ratio);
        const walk = (node: LayoutNode) => {
          if (node.kind === "pane") return;
          if (node.id === splitId) {
            node.ratio = clamped;
            return;
          }
          walk(node.first);
          walk(node.second);
        };
        walk(s.layout);
      });
    },

    focusPane: (paneId: string) => {
      set((s) => {
        if (s.focusedPaneId === paneId) return;
        const pane = findPane(s.layout, paneId);
        if (!pane) return;
        s.focusedPaneId = paneId;
        s.activeTabId = pane.activeTabId;
      });
    },

    setActiveTabForSession: (sessionId: string) => {
      set((s) => {
        reconcile(s);
        const tab = s.tabs.find((t) => t.sessionId === sessionId);
        if (tab) activateTab(s, tab.id);
      });
    },

    setTabSessionId: (tabId: string, sessionId: string) => {
      set((s) => {
        const tab = s.tabs.find((t) => t.id === tabId);
        if (tab) {
          tab.sessionId = sessionId;
        }
      });
    },

    setTabTitle: (id: string, title: string, fullPreview?: string) => {
      set((s) => {
        const tab = s.tabs.find((t) => t.id === id);
        if (tab) {
          tab.title = title;
          if (fullPreview !== undefined) {
            tab.fullPreview = fullPreview;
          }
        }
      });
    },

    openOverview: () => {
      set((s) => {
        s.overviewActive = true;
      });
    },

    closeOverview: () => {
      set((s) => {
        s.overviewActive = false;
      });
    },

    toggleOverview: () => {
      set((s) => {
        s.overviewActive = !s.overviewActive;
      });
    },

    browserTabs: {},

    setBrowserOpen: (tabId: string, open: boolean) => {
      set((s) => {
        if (open) s.browserTabs[tabId] = true;
        else delete s.browserTabs[tabId];
      });
    },

    toggleBrowser: (tabId: string) => {
      set((s) => {
        if (s.browserTabs[tabId]) delete s.browserTabs[tabId];
        else s.browserTabs[tabId] = true;
      });
    },
  })),
);
