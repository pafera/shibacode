import { beforeEach, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { useKeyboardShortcuts } from "./useKeyboardShortcuts";
import { useUiStore } from "../stores/ui";
import { useDomainStore } from "../stores/domain";
import { Project, Tab } from "../types";


function project(cwd: string): Project {
  return {
    cwd,
    name: cwd.split("/").pop() ?? cwd,
    session_count: 0,
    last_updated_unix: 0,
  };
}

function pressKey(code: string, opts: Partial<KeyboardEventInit> = {}) {
  window.dispatchEvent(
    new KeyboardEvent("keydown", { code, metaKey: true, ...opts }),
  );
}

beforeEach(() => {
  useUiStore.setState({ tabs: [], activeTabId: null });
  useDomainStore.setState({ projects: [], sessionsByCwd: {} });
});

// ── Cmd+W ──────────────────────────────────────────────────────────

test("Cmd+W closes the active tab", () => {
  const tab: Tab = { id: "conv-1", kind: "conversation", title: "c", cwd: "/a" };
  useUiStore.setState({ tabs: [tab], activeTabId: "conv-1" });

  const { unmount } = renderHook(() => useKeyboardShortcuts());
  pressKey("KeyW");

  expect(useUiStore.getState().tabs).toHaveLength(0);
  unmount();
});

test("Cmd+W is a no-op when no tabs exist", () => {
  const { unmount } = renderHook(() => useKeyboardShortcuts());
  pressKey("KeyW");

  expect(useUiStore.getState().tabs).toHaveLength(0);
  // Should not throw despite activeTabId being null
  unmount();
});

test("Ctrl+W also closes the active tab (cross-platform)", () => {
  const tab: Tab = { id: "conv-1", kind: "conversation", title: "c", cwd: "/a" };
  useUiStore.setState({ tabs: [tab], activeTabId: "conv-1" });

  const { unmount } = renderHook(() => useKeyboardShortcuts());
  pressKey("KeyW", { metaKey: false, ctrlKey: true });

  expect(useUiStore.getState().tabs).toHaveLength(0);
  unmount();
});

// ── Cmd+N ──────────────────────────────────────────────────────────

test("Cmd+N opens a new conversation in the active tab's cwd", () => {
  const tab: Tab = { id: "conv-1", kind: "conversation", title: "c", cwd: "/a" };
  useUiStore.setState({ tabs: [tab], activeTabId: "conv-1" });

  const { unmount } = renderHook(() => useKeyboardShortcuts());
  pressKey("KeyN");

  const { tabs, activeTabId } = useUiStore.getState();
  expect(tabs).toHaveLength(2);
  const opened = tabs.find((t) => t.id === activeTabId)!;
  expect(opened.kind).toBe("conversation");
  expect(opened.cwd).toBe("/a");
  unmount();
});

test("Cmd+N falls back to the first project cwd when no tab is active", () => {
  useDomainStore.setState({ projects: [project("/p")], sessionsByCwd: {} });

  const { unmount } = renderHook(() => useKeyboardShortcuts());
  pressKey("KeyN");

  const { tabs } = useUiStore.getState();
  expect(tabs).toHaveLength(1);
  expect(tabs[0].kind).toBe("conversation");
  expect(tabs[0].cwd).toBe("/p");
  unmount();
});

test("Cmd+N is a no-op when no tab and no project exists", () => {
  const { unmount } = renderHook(() => useKeyboardShortcuts());
  pressKey("KeyN");

  expect(useUiStore.getState().tabs).toHaveLength(0);
  unmount();
});

test("Ctrl+N also opens a new conversation (cross-platform)", () => {
  const tab: Tab = { id: "conv-1", kind: "conversation", title: "c", cwd: "/a" };
  useUiStore.setState({ tabs: [tab], activeTabId: "conv-1" });

  const { unmount } = renderHook(() => useKeyboardShortcuts());
  pressKey("KeyN", { metaKey: false, ctrlKey: true });

  const { tabs } = useUiStore.getState();
  expect(tabs).toHaveLength(2);
  unmount();
});

// ── Edge cases ─────────────────────────────────────────────────────

test("auto-repeat (held keys) is ignored", () => {
  const tab: Tab = { id: "conv-1", kind: "conversation", title: "c", cwd: "/a" };
  useUiStore.setState({ tabs: [tab], activeTabId: "conv-1" });

  const { unmount } = renderHook(() => useKeyboardShortcuts());
  pressKey("KeyW", { repeat: true });
  pressKey("KeyW", { repeat: true });

  // Tab still open — repeat events were skipped
  expect(useUiStore.getState().tabs).toHaveLength(1);
  unmount();
});

test("plain letter without modifier does nothing", () => {
  const tab: Tab = { id: "conv-1", kind: "conversation", title: "c", cwd: "/a" };
  useUiStore.setState({ tabs: [tab], activeTabId: "conv-1" });

  const { unmount } = renderHook(() => useKeyboardShortcuts());
  window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyW" }));
  window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyN" }));

  // No tab closed, no new tab
  const { tabs } = useUiStore.getState();
  expect(tabs).toHaveLength(1);
  expect(tabs[0].id).toBe("conv-1");
  unmount();
});

test("Cmd+W switches to adjacent tab after closing active", () => {
  const tabA: Tab = { id: "conv-1", kind: "conversation", title: "a", cwd: "/a" };
  const tabB: Tab = { id: "conv-2", kind: "conversation", title: "b", cwd: "/b" };
  useUiStore.setState({ tabs: [tabA, tabB], activeTabId: "conv-2" });

  const { unmount } = renderHook(() => useKeyboardShortcuts());
  pressKey("KeyW");

  const { tabs, activeTabId } = useUiStore.getState();
  expect(tabs).toHaveLength(1);
  expect(tabs[0].id).toBe("conv-1");
  expect(activeTabId).toBe("conv-1");
  unmount();
});
