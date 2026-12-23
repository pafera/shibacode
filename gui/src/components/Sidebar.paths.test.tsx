import { vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import { useUiStore } from "../stores/ui";
import { useDomainStore } from "../stores/domain";
import type { Tab } from "../types";
import Sidebar from "./Sidebar";

const PROJECTS = [
  // Two projects that differ only by drive: the parent-folder label has to
  // keep the drive, or both rows read "proj" with nothing to tell them apart.
  { cwd: "C:/proj", name: "proj-c", session_count: 0, last_updated_unix: 300 },
  { cwd: "D:/proj", name: "proj-d", session_count: 0, last_updated_unix: 200 },
  // A project whose folder name has a space in it.
  { cwd: "C:/Users/ada/my project", name: "my project", session_count: 0, last_updated_unix: 100 },
];

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (cmd: string) => {
    if (cmd === "list_projects") return PROJECTS;
    if (cmd === "list_sessions_paginated") return { sessions: [], total_count: 0 };
    if (cmd === "list_recent_sessions") return [];
    if (cmd === "pty_status") return { command: null, cwd: null };
    return [];
  }),
}));

describe("Sidebar Windows paths", () => {
  beforeEach(() => {
    useDomainStore.setState({
      projects: PROJECTS,
      sessionsByCwd: {},
      sessionTotalCounts: {},
    });
    useUiStore.setState({ tabs: [], activeTabId: null });
  });

  it("disambiguates two projects sharing a folder name by their drive", async () => {
    render(<Sidebar width={220} />);

    await waitFor(() => expect(screen.getByText("proj-c")).toBeVisible());
    // The parent-folder line under each name: C: for the one at the drive
    // root, D: for the other — not a bare "/" or an empty label.
    expect(screen.getByText("C:")).toBeTruthy();
    expect(screen.getByText("D:")).toBeTruthy();
  });

  it("names an Active Sessions group after the folder, not the whole path", async () => {
    const tab: Tab = {
      id: "conv-1",
      kind: "conversation",
      title: "Fix login",
      cwd: "C:/Users/ada/my project",
      sessionPath: "C:/Users/ada/my project/session-1.json",
    };
    useUiStore.setState({ tabs: [tab], activeTabId: "conv-1" });

    render(<Sidebar width={220} />);

    const list = await screen.findByRole("list", { name: "Active sessions" });
    expect(within(list).getByText("my project")).toBeVisible();
    expect(within(list).queryByText("C:/Users/ada/my project")).toBeNull();
  });
});
