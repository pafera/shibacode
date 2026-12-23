import { vi } from "vitest";
import { render, fireEvent, waitFor, screen, within } from "@testing-library/react";
import { useUiStore } from "../stores/ui";
import { useDomainStore } from "../stores/domain";
import { Tab } from "../types";
import Sidebar from "./Sidebar";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (cmd: string) => {
    if (cmd === "list_projects") {
      return [
        { cwd: "/a", name: "project-a", session_count: 1, last_updated_unix: 100 },
        { cwd: "/b", name: "project-b", session_count: 1, last_updated_unix: 200 },
      ];
    }
    if (cmd === "list_sessions_paginated") return { sessions: [], total_count: 0 };
    if (cmd === "list_recent_sessions") return [];
    if (cmd === "pty_status") return { command: null, cwd: null };
    return [];
  }),
}));

const convA: Tab = {
  id: "conv-1",
  kind: "conversation",
  title: "Fix login",
  cwd: "/a",
  sessionPath: "/a/session-1.json",
};
const convB: Tab = {
  id: "conv-2",
  kind: "conversation",
  title: "Add feature",
  cwd: "/b",
  sessionPath: "/b/session-1.json",
};

describe("Sidebar Active Sessions", () => {
  beforeEach(() => {
    useDomainStore.setState({
      projects: [
        { cwd: "/a", name: "project-a", session_count: 1, last_updated_unix: 100 },
        { cwd: "/b", name: "project-b", session_count: 1, last_updated_unix: 200 },
      ],
      sessionsByCwd: {},
      sessionTotalCounts: {},
    });
    useUiStore.setState({ tabs: [], activeTabId: null });
  });

  it("renders nothing when no tabs are open", async () => {
    render(<Sidebar width={220} />);

    await waitFor(() => {
      expect(screen.queryByText("Active Sessions")).not.toBeInTheDocument();
    });
  });

  it("renders Active Sessions heading and rows when conversation tabs exist", async () => {
    useUiStore.setState({ tabs: [convA], activeTabId: "conv-1" });

    render(<Sidebar width={220} />);

    await waitFor(() => {
      expect(screen.getByText("Active Sessions")).toBeVisible();
      expect(screen.getByText("Fix login")).toBeVisible();
      // Scope to the Active Sessions list to avoid matching project tree text
      const sessionList = screen.getByRole("list", { name: "Active sessions" });
      expect(within(sessionList).getByText("project-a")).toBeVisible();
    });
  });

  it("groups two sessions of one project under a single project header", async () => {
    const second: Tab = {
      id: "conv-3",
      kind: "conversation",
      title: "Fix signup",
      cwd: "/a",
      sessionPath: "/a/session-2.json",
    };
    useUiStore.setState({ tabs: [convA, second], activeTabId: "conv-1" });

    render(<Sidebar width={220} />);

    await waitFor(() => {
      const list = screen.getByRole("list", { name: "Active sessions" });
      // One header for the project, not one per session row.
      expect(within(list).getAllByText("project-a")).toHaveLength(1);
      expect(within(list).getByText("Fix login")).toBeVisible();
      expect(within(list).getByText("Fix signup")).toBeVisible();
    });
  });

  it("hangs a terminal under the session it was opened from", async () => {
    const term: Tab = {
      id: "term-1",
      kind: "terminal",
      title: "a",
      cwd: "/a",
      parentTabId: "conv-1",
    };
    useUiStore.setState({ tabs: [convA, term], activeTabId: "conv-1" });

    render(<Sidebar width={220} />);

    const list = screen.getByRole("list", { name: "Active sessions" });
    const leaf = await within(list).findByRole("button", { name: "Activate terminal: /a" });
    const sessionRow = within(list).getByRole("button", {
      name: "Activate: Fix login — project-a",
    });
    // Document order: the session row comes first, its terminal beneath it.
    expect(
      sessionRow.compareDocumentPosition(leaf) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(leaf.parentElement).toHaveStyle({ paddingLeft: "26px" });
  });

  it("re-homes a terminal whose session is no longer open under the project", async () => {
    const term: Tab = {
      id: "term-1",
      kind: "terminal",
      title: "a",
      cwd: "/a",
      parentTabId: "conv-closed",
    };
    useUiStore.setState({ tabs: [term], activeTabId: "term-1" });

    render(<Sidebar width={220} />);

    const list = screen.getByRole("list", { name: "Active sessions" });
    expect(within(list).getByText("project-a")).toBeVisible();
    const leaf = within(list).getByRole("button", { name: "Activate terminal: /a" });
    expect(leaf.parentElement).toHaveStyle({ paddingLeft: "14px" });
  });

  it("clicking an active session row activates that tab", async () => {
    useUiStore.setState({ tabs: [convA, convB], activeTabId: "conv-1" });

    render(<Sidebar width={220} />);

    await waitFor(() => {
      expect(screen.getByText("Add feature")).toBeVisible();
    });

    const row2 = screen.getByRole("button", {
      name: "Activate: Add feature — project-b",
    });
    fireEvent.click(row2);

    expect(useUiStore.getState().activeTabId).toBe("conv-2");
  });

  it("clicking a terminal leaf activates its tab", async () => {
    const term: Tab = { id: "term-1", kind: "terminal", title: "a", cwd: "/a" };
    useUiStore.setState({ tabs: [convA, term], activeTabId: "conv-1" });

    render(<Sidebar width={220} />);

    const list = screen.getByRole("list", { name: "Active sessions" });
    fireEvent.click(within(list).getByRole("button", { name: "Activate terminal: /a" }));

    expect(useUiStore.getState().activeTabId).toBe("term-1");
  });

  it("close button removes the tab from the store", async () => {
    useUiStore.setState({ tabs: [convA], activeTabId: "conv-1" });

    render(<Sidebar width={220} />);

    await waitFor(() => {
      expect(screen.getByText("Active Sessions")).toBeVisible();
    });

    // Hover the row to reveal the close button
    const row = screen.getByRole("button", {
      name: "Activate: Fix login — project-a",
    });
    fireEvent.mouseEnter(row);

    const closeBtn = screen.getByRole("button", { name: "Close session" });
    fireEvent.click(closeBtn);

    expect(useUiStore.getState().tabs.find((t) => t.id === "conv-1")).toBeUndefined();
  });

  it("section disappears when last conversation tab is closed", async () => {
    useUiStore.setState({ tabs: [convA], activeTabId: "conv-1" });

    render(<Sidebar width={220} />);

    await waitFor(() => {
      expect(screen.getByText("Active Sessions")).toBeVisible();
    });

    // Hover the row to reveal the close button, then click it
    const row = screen.getByRole("button", {
      name: "Activate: Fix login — project-a",
    });
    fireEvent.mouseEnter(row);

    const closeBtn = screen.getByRole("button", { name: "Close session" });
    fireEvent.click(closeBtn);

    await waitFor(() => {
      expect(screen.queryByText("Active Sessions")).not.toBeInTheDocument();
    });
  });
});
