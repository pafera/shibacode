import { vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { useUiStore } from "../stores/ui";
import { useDomainStore } from "../stores/domain";
import Sidebar from "./Sidebar";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (cmd: string) => {
    if (cmd === "list_projects") {
      return [{ cwd: "/a", name: "project-a", session_count: 1, last_updated_unix: 100 }];
    }
    if (cmd === "list_sessions_paginated") return { sessions: [], total_count: 0 };
    if (cmd === "list_recent_sessions") return [];
    if (cmd === "pty_status") return { command: null, cwd: null };
    return [];
  }),
}));

// Linux-side rendering hazards, not layout: WebKitGTK can resolve the bare
// generic `monospace` to a face reporting zero ascent/descent, and the
// fullwidth plus has no font coverage at all on a stock Linux install. Both
// showed up as a collapsed search pill and a missing "new project" icon.
describe("Sidebar fonts and glyphs", () => {
  beforeEach(() => {
    useDomainStore.setState({
      projects: [{ cwd: "/a", name: "project-a", session_count: 1, last_updated_unix: 100 }],
      sessionsByCwd: {},
      sessionTotalCounts: {},
    });
    useUiStore.setState({ tabs: [], activeTabId: null });
  });

  it("asks for the shared monospace stack instead of the bare generic", () => {
    render(<Sidebar width={220} />);

    // --ui-mono is the named-face list (lib/fonts.ts); the bare generic can
    // resolve to a zero-metric face on Linux and collapse every inline box.
    expect(screen.getByRole("navigation")).toHaveStyle({ fontFamily: "var(--ui-mono)" });
  });

  it("draws the new-project icon with a plus the Linux faces can render", async () => {
    render(<Sidebar width={220} />);

    const newProject = await screen.findByRole("button", { name: "New project" });
    expect(newProject.textContent).toContain("+");
    // U+FF0B is missing from every installed monospace face, so it drew as
    // nothing and left a hole in the icon column.
    expect(document.body.textContent).not.toContain("\uFF0B");
  });

  it("makes Settings a real button, so the keyboard reaches it", () => {
    render(<Sidebar width={220} />);
    expect(screen.getByRole("button", { name: "Open settings" }).tagName).toBe("BUTTON");
  });

  it("gives the new-project icon the project row's icon column width", async () => {
    render(<Sidebar width={220} />);

    const newProject = await screen.findByRole("button", { name: "New project" });
    // 23px matches the md ▾ Pill on a project row (2×8px padding + the glyph),
    // so both labels start on the same x instead of the new-project label
    // sitting to the left of them.
    expect(newProject.firstElementChild).toHaveStyle({ width: "23px" });
  });
});
