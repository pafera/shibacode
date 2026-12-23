import { vi } from "vitest";

const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: any[]) => invokeMock(...a) }));

import { render, fireEvent, waitFor } from "@testing-library/react";
import SessionManagementSettings from "./SessionManagementSettings";
import { useDomainStore } from "../stores/domain";
import type { Project, SessionInfo } from "../types";

function project(cwd: string, name: string, count: number): Project {
  return { cwd, name, session_count: count, last_updated_unix: 100 };
}

function session(cwd: string, id: string, preview: string | null): SessionInfo {
  return {
    path: `/sessions/${id}.json`,
    cwd,
    id,
    model: "m",
    created_unix: 1,
    updated_unix: 2,
    messages_count: 3,
    first_user_preview: preview,
    turns_count: 1,
  };
}

beforeEach(() => {
  invokeMock.mockReset();
  useDomainStore.setState({ projects: [], sessionsByCwd: {}, sessionTotalCounts: {} });
});

async function renderTree() {
  const p1 = project("/proj/a", "a", 2);
  const p2 = project("/proj/b", "b", 1);
  invokeMock.mockImplementation((cmd: string, args?: Record<string, unknown>) => {
    if (cmd === "list_projects") {
      // Reflect deletes in session_count, like the real backend would.
      const deleted = invokeMock.mock.calls.filter((c) => c[0] === "delete_sessions").flatMap((c) => c[1]?.paths ?? []);
      return Promise.resolve([
        { ...p1, session_count: Math.max(0, p1.session_count - deleted.filter((p) => p.startsWith("/sessions/s") && p !== "/sessions/s3.json").length) },
        { ...p2, session_count: Math.max(0, p2.session_count - deleted.filter((p) => p === "/sessions/s3.json").length) },
      ]);
    }
    if (cmd === "list_sessions_paginated") {
      const cwd = args?.cwd as string;
      const all =
        cwd === "/proj/a"
          ? [session(cwd, "s1", "first"), session(cwd, "s2", "second")]
          : [session(cwd, "s3", "third")];
      // Live model of deletes: sessions removed by delete_sessions vanish from later reads.
      const deleted = invokeMock.mock.calls.filter((c) => c[0] === "delete_sessions").flatMap((c) => c[1]?.paths ?? []);
      return { sessions: all.filter((s) => !deleted.includes(s.path)), total_count: all.length };
    }
    if (cmd === "delete_sessions") return Promise.resolve([]);
    return Promise.resolve(undefined);
  });
  const ui = render(<SessionManagementSettings />);
  await waitFor(() => expect(invokeMock).toHaveBeenCalledWith("list_projects"));
  return ui;
}

describe("SessionManagementSettings", () => {
  it("expands a project and lists its sessions", async () => {
    const { findByLabelText, findByRole } = await renderTree();
    fireEvent.click(await findByRole("button", { name: "Expand a" }));
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith("list_sessions_paginated", { cwd: "/proj/a", limit: 1000, offset: 0 }));
    expect(await findByLabelText("Select session first")).toBeTruthy();
    expect(await findByLabelText("Select session second")).toBeTruthy();
  });

  it("selects on click and shows the toolbar with Delete / Select All / Clear", async () => {
    const { findByLabelText, findByText, findByRole, queryByText } = await renderTree();
    fireEvent.click(await findByRole("button", { name: "Expand a" }));
    const box = await findByLabelText("Select session first");
    expect(queryByText("Delete")).toBeNull();
    fireEvent.click(box);
    expect(await findByText("Delete")).toBeTruthy();
    expect(await findByText("Select All")).toBeTruthy();
    expect(await findByText("Clear selection")).toBeTruthy();
    expect((box as HTMLInputElement).checked).toBe(true);
  });

  it("shift+click selects the range from the last clicked checkbox", async () => {
    const { findByLabelText, findByText, findByRole } = await renderTree();
    fireEvent.click(await findByRole("button", { name: "Expand a" }));
    const first = await findByLabelText("Select session first");
    const second = await findByLabelText("Select session second");
    fireEvent.click(first);
    fireEvent.click(second, { shiftKey: true });
    expect((first as HTMLInputElement).checked).toBe(true);
    expect((second as HTMLInputElement).checked).toBe(true);
    expect((await findByText(/selected/)).textContent).toContain("2 selected");
  });

  it("Select All checks every loaded session; Clear empties the selection", async () => {
    const { findByLabelText, findByText, findByRole } = await renderTree();
    fireEvent.click(await findByRole("button", { name: "Expand a" }));
    fireEvent.click(await findByRole("button", { name: "Expand b" }));
    const s1 = await findByLabelText("Select session first");
    const s3 = await findByLabelText("Select session third");
    fireEvent.click(s1);
    fireEvent.click(await findByText("Select All"));
    expect((s1 as HTMLInputElement).checked).toBe(true);
    expect((s3 as HTMLInputElement).checked).toBe(true);
    fireEvent.click(await findByText("Clear selection"));
    expect((s1 as HTMLInputElement).checked).toBe(false);
    expect((s3 as HTMLInputElement).checked).toBe(false);
  });

  it("Delete confirms, invokes delete_sessions with the selected paths, and drops the rows", async () => {
    const { findByLabelText, findByText, findByRole, queryByLabelText } = await renderTree();
    fireEvent.click(await findByRole("button", { name: "Expand a" }));
    fireEvent.click(await findByLabelText("Select session first"));
    fireEvent.click(await findByText("Delete"));
    fireEvent.click(await findByText("Confirm"));
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("delete_sessions", { paths: ["/sessions/s1.json"] }),
    );
    await waitFor(() => expect(queryByLabelText("Select session first")).toBeNull());
    expect(await findByLabelText("Select session second")).toBeTruthy();
  });

  it("project checkbox selects every session of that project, and again clears them", async () => {
    const { findByLabelText, findByRole, findByText } = await renderTree();
    fireEvent.click(await findByRole("button", { name: "Expand a" }));
    const first = await findByLabelText("Select session first");
    const second = await findByLabelText("Select session second");
    const box = await findByLabelText("Select all sessions for a");
    fireEvent.click(box);
    expect((first as HTMLInputElement).checked).toBe(true);
    expect((second as HTMLInputElement).checked).toBe(true);
    expect((await findByText(/selected/)).textContent).toContain("2 selected");
    fireEvent.click(box);
    expect((first as HTMLInputElement).checked).toBe(false);
    expect((second as HTMLInputElement).checked).toBe(false);
  });

  it("project checkbox selects a not-yet-expanded project's sessions without expanding it", async () => {
    const { findByLabelText, findByText, queryByLabelText } = await renderTree();
    const box = await findByLabelText("Select all sessions for b");
    fireEvent.click(box);
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith("list_sessions_paginated", { cwd: "/proj/b", limit: 1000, offset: 0 }));
    expect((await findByText(/selected/)).textContent).toContain("1 selected");
    expect(queryByLabelText("Select session third")).toBeNull();
  });

  it("after delete, refreshes the shared domain store so the sidebar updates immediately", async () => {
    useDomainStore.setState({
      projects: [project("/proj/a", "a", 2)],
      sessionsByCwd: { "/proj/a": [session("/proj/a", "s1", "first"), session("/proj/a", "s2", "second")] },
      sessionTotalCounts: { "/proj/a": 2 },
    });
    const { findByLabelText, findByText, findByRole } = await renderTree();
    fireEvent.click(await findByRole("button", { name: "Expand a" }));
    fireEvent.click(await findByLabelText("Select session first"));
    fireEvent.click(await findByText("Delete"));
    fireEvent.click(await findByText("Confirm"));
    await waitFor(() => {
      const sidebarSessions = useDomainStore.getState().sessionsByCwd["/proj/a"] ?? [];
      expect(sidebarSessions.map((s) => s.id)).toEqual(["s2"]);
      expect(useDomainStore.getState().projects[0].session_count).toBe(1);
    });
  });

  it("surfaces per-path delete errors returned by the backend", async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "list_projects") return Promise.resolve([project("/proj/a", "a", 1)]);
      if (cmd === "list_sessions_paginated")
        return Promise.resolve({ sessions: [session("/proj/a", "s1", "first")], total_count: 1 });
      if (cmd === "delete_sessions") return Promise.resolve(["/sessions/s1.json: currently open"]);
      return Promise.resolve(undefined);
    });
    const { findByLabelText, findByText, findByRole } = render(<SessionManagementSettings />);
    fireEvent.click(await findByRole("button", { name: "Expand a" }));
    fireEvent.click(await findByLabelText("Select session first"));
    fireEvent.click(await findByText("Delete"));
    fireEvent.click(await findByText("Confirm"));
    expect(await findByRole("alert")).toHaveTextContent("currently open");
  });
});
