import { beforeEach } from "vitest";
import { renderHook } from "@testing-library/react";
import { useTerminalShortcut } from "./useTerminalShortcut";
import { useUiStore } from "../stores/ui";
import { useDomainStore } from "../stores/domain";
import { Project, Tab } from "../types";

function project(cwd: string): Project {
  return { cwd, name: cwd.split("/").pop() ?? cwd, session_count: 0, last_updated_unix: 0 };
}

function pressCmdT(opts: Partial<KeyboardEventInit> = {}) {
  window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyT", metaKey: true, ...opts }));
}

beforeEach(() => {
  useUiStore.setState({ tabs: [], activeTabId: null });
  useDomainStore.setState({ projects: [], sessionsByCwd: {} });
});

test("Cmd+T opens a terminal in the active tab's cwd", () => {
  const tab: Tab = { id: "term-1", kind: "terminal", title: "a", cwd: "/a" };
  useUiStore.setState({ tabs: [tab], activeTabId: "term-1" });

  const { unmount } = renderHook(() => useTerminalShortcut());
  pressCmdT();

  const { tabs, activeTabId } = useUiStore.getState();
  expect(tabs).toHaveLength(2);
  const opened = tabs.find((t) => t.id === activeTabId)!;
  expect(opened.kind).toBe("terminal");
  expect(opened.cwd).toBe("/a");
  unmount();
});

test("Ctrl+T works too, and falls back to the first project when no tab is active", () => {
  useDomainStore.setState({ projects: [project("/p")], sessionsByCwd: {} });

  const { unmount } = renderHook(() => useTerminalShortcut());
  pressCmdT({ metaKey: false, ctrlKey: true });

  const { tabs } = useUiStore.getState();
  expect(tabs).toHaveLength(1);
  expect(tabs[0].kind).toBe("terminal");
  expect(tabs[0].cwd).toBe("/p");
  unmount();
});

test("Cmd+T is a no-op when there is no tab and no project", () => {
  const { unmount } = renderHook(() => useTerminalShortcut());
  pressCmdT();
  expect(useUiStore.getState().tabs).toHaveLength(0);
  unmount();
});

test("plain 't' without a modifier does nothing", () => {
  const tab: Tab = { id: "term-1", kind: "terminal", title: "a", cwd: "/a" };
  useUiStore.setState({ tabs: [tab], activeTabId: "term-1" });

  const { unmount } = renderHook(() => useTerminalShortcut());
  window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyT" }));

  expect(useUiStore.getState().tabs).toHaveLength(1);
  unmount();
});

test("auto-repeat (held keys) opens only one terminal", () => {
  const tab: Tab = { id: "term-1", kind: "terminal", title: "a", cwd: "/a" };
  useUiStore.setState({ tabs: [tab], activeTabId: "term-1" });

  const { unmount } = renderHook(() => useTerminalShortcut());
  pressCmdT();
  pressCmdT({ repeat: true });
  pressCmdT({ repeat: true });

  expect(useUiStore.getState().tabs).toHaveLength(2);
  unmount();
});
