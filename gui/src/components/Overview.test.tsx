import { vi } from "vitest";
import { render, fireEvent, screen, within } from "@testing-library/react";
import Overview from "./Overview";
import { useUiStore } from "../stores/ui";
import { useDomainStore } from "../stores/domain";
import { tabSnapshotRegistry } from "../lib/tabSnapshot";
import { Tab } from "../types";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => []) }));

const convTab: Tab = {
  id: "conv-1",
  kind: "conversation",
  title: "Fix login",
  cwd: "/a",
  sessionPath: "/a/s1.json",
  fullPreview: "Fix the login bug",
};
const termTab: Tab = { id: "term-1", kind: "terminal", title: "shell", cwd: "/b" };

describe("Overview", () => {
  beforeEach(() => {
    tabSnapshotRegistry.clear();
    useDomainStore.setState({
      projects: [
        { cwd: "/a", name: "project-a", session_count: 1, last_updated_unix: 0 },
        { cwd: "/b", name: "project-b", session_count: 0, last_updated_unix: 0 },
      ],
    });
    useUiStore.setState({ tabs: [convTab, termTab], activeTabId: "conv-1", overviewActive: true });
  });

  it("renders one block per open tab with project + title", () => {
    render(<Overview />);
    expect(screen.getByText("2 open tabs · Esc to return")).toBeVisible();
    expect(screen.getByText("project-a")).toBeVisible();
    expect(screen.getByText("project-b")).toBeVisible();
    expect(screen.getByText("Fix login")).toBeVisible();
    expect(screen.getByText("shell")).toBeVisible();
  });

  it("renders the live snapshot when a tab has registered one", () => {
    tabSnapshotRegistry.set("term-1", () => ["$ ls", "Cargo.toml  src"]);
    render(<Overview />);
    expect(screen.getByText(/Cargo\.toml/)).toBeVisible();
  });

  it("falls back to the subtitle when no snapshot is registered", () => {
    render(<Overview />);
    expect(screen.getByText("Fix the login bug")).toBeVisible();
  });

  it("clicking a block switches to that tab and closes the overview", () => {
    render(<Overview />);
    fireEvent.click(screen.getByRole("button", { name: "Switch to project-b — shell" }));
    const state = useUiStore.getState();
    expect(state.activeTabId).toBe("term-1");
    expect(state.overviewActive).toBe(false);
  });

  it("Escape closes the overview without switching tabs", () => {
    render(<Overview />);
    const dialog = screen.getByRole("dialog", { name: "Tab overview" });
    fireEvent.keyDown(dialog, { key: "Escape" });
    const state = useUiStore.getState();
    expect(state.overviewActive).toBe(false);
    expect(state.activeTabId).toBe("conv-1");
  });

  it("shows an empty state when there are no open tabs", () => {
    useUiStore.setState({ tabs: [], activeTabId: null, overviewActive: true });
    render(<Overview />);
    expect(screen.getByText("No open tabs")).toBeVisible();
  });

  it("marks the active tab's block with aria-current", () => {
    render(<Overview />);
    const active = screen.getByRole("button", { name: "Switch to project-a — Fix login" });
    expect(active).toHaveAttribute("aria-current", "true");
    const list = screen.getByRole("list", { name: "Open tabs" });
    expect(within(list).getAllByRole("button").length).toBe(2);
  });
});
