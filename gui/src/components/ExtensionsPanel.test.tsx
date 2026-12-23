import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { ExtensionsPanel } from "./ExtensionsPanel";

const m = vi.hoisted(() => ({
  listMemoryProposals: vi.fn(),
  dismissMemoryProposal: vi.fn(),
  clearMemoryProposals: vi.fn(),
  listNotes: vi.fn(),
  listPacks: vi.fn(),
  listSkills: vi.fn(),
  updatePack: vi.fn(),
  removePack: vi.fn(),
}));
vi.mock("../bridge/commands", () => m);

describe("ExtensionsPanel", () => {
  beforeEach(() => {
    for (const fn of Object.values(m)) fn.mockReset();
    m.listMemoryProposals.mockResolvedValue([]);
    m.listNotes.mockResolvedValue([]);
    m.listPacks.mockResolvedValue([]);
    m.listSkills.mockResolvedValue([]);
  });

  it("shows an empty state per tab rather than a blank panel", async () => {
    render(<ExtensionsPanel cwd="/repo" onClose={vi.fn()} />);
    await waitFor(() => expect(screen.getByText(/Nothing queued for this project/)).toBeInTheDocument());

    fireEvent.click(screen.getByText("Notes"));
    expect(screen.getByText(/in this project yet/)).toBeInTheDocument();

    fireEvent.click(screen.getByText("Packs"));
    expect(screen.getByText("No packs installed.")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Skills"));
    expect(screen.getByText(/bundles found/)).toBeInTheDocument();
  });

  it("dismisses one memory proposal by its core index and re-reads the list", async () => {
    m.listMemoryProposals
      .mockResolvedValueOnce([
        { index: 1, observation: "first", source: "lesson-gate", session_id: null, at: null },
        { index: 2, observation: "second", source: "lesson-gate", session_id: null, at: null },
      ])
      .mockResolvedValue([
        { index: 1, observation: "second", source: "lesson-gate", session_id: null, at: null },
      ]);
    m.dismissMemoryProposal.mockResolvedValue(true);

    render(<ExtensionsPanel cwd="/repo" onClose={vi.fn()} />);
    await waitFor(() => expect(screen.getByText("first")).toBeInTheDocument());

    fireEvent.click(screen.getAllByText("Dismiss")[0]);
    await waitFor(() => expect(m.dismissMemoryProposal).toHaveBeenCalledWith("/repo", 1));
    await waitFor(() => expect(screen.queryByText("first")).not.toBeInTheDocument());
    expect(screen.getByText("second")).toBeInTheDocument();
  });

  // The finding asks for remove/disable "where core already supports that".
  // Notes are the case where it does not: the tools own that write.
  it("lists notes read-only, with no remove control", async () => {
    m.listNotes.mockResolvedValue([
      { kind: "bug", title: "flaky test", detail_path: "docs/bugs-flaky-test.md", body: "### flaky test\n\nwhy" },
      { kind: "decision", title: "use tokio", detail_path: null, body: "### use tokio" },
    ]);
    render(<ExtensionsPanel cwd="/repo" onClose={vi.fn()} />);
    await waitFor(() => expect(screen.getByText("Notes (2)")).toBeInTheDocument());
    fireEvent.click(screen.getByText("Notes (2)"));

    expect(screen.getByText("flaky test")).toBeInTheDocument();
    expect(screen.getByText("docs/bugs-flaky-test.md")).toBeInTheDocument();
    expect(screen.getByText("use tokio")).toBeInTheDocument();
    expect(screen.queryByText("Remove")).not.toBeInTheDocument();
    expect(screen.getByText(/Read-only/)).toBeInTheDocument();
  });

  it("updates and removes a pack through core, and flags an uninstalled hooks.toml", async () => {
    m.listPacks.mockResolvedValue([
      {
        name: "acme",
        dir: "/cfg/packs/acme",
        origin: "https://example.com/acme.git",
        summary: "2 skills, 1 command",
        skills: ["a", "b"],
        commands: ["c"],
        recipes: [],
        declares_hooks: true,
      },
    ]);
    m.updatePack.mockResolvedValue("Already up to date.");
    m.removePack.mockResolvedValue("removed /cfg/packs/acme");

    render(<ExtensionsPanel cwd="/repo" onClose={vi.fn()} />);
    await waitFor(() => expect(screen.getByText("Packs (1)")).toBeInTheDocument());
    fireEvent.click(screen.getByText("Packs (1)"));
    expect(screen.getByText(/hooks.toml/)).toBeInTheDocument();

    fireEvent.click(screen.getByText("Update"));
    await waitFor(() => expect(m.updatePack).toHaveBeenCalledWith("acme"));
    await waitFor(() => expect(screen.getByText("Already up to date.")).toBeInTheDocument());

    fireEvent.click(screen.getByText("Remove"));
    await waitFor(() => expect(m.removePack).toHaveBeenCalledWith("acme"));
  });

  it("reports a failed pack operation instead of silently re-rendering", async () => {
    m.listPacks.mockResolvedValue([
      { name: "acme", dir: "/cfg/packs/acme", origin: null, summary: "1 skill", skills: ["a"], commands: [], recipes: [], declares_hooks: false },
    ]);
    m.updatePack.mockRejectedValue("updating `acme` failed: not a fast-forward");

    render(<ExtensionsPanel cwd="/repo" onClose={vi.fn()} />);
    await waitFor(() => expect(screen.getByText("Packs (1)")).toBeInTheDocument());
    fireEvent.click(screen.getByText("Packs (1)"));
    fireEvent.click(screen.getByText("Update"));
    await waitFor(() => expect(screen.getByText(/not a fast-forward/)).toBeInTheDocument());
  });

  it("lists skills with their SKILL.md body behind a disclosure", async () => {
    m.listSkills.mockResolvedValue([
      { name: "shipit", description: "release checklist", body: "1. tag\n2. push" },
    ]);
    render(<ExtensionsPanel cwd="/repo" onClose={vi.fn()} />);
    await waitFor(() => expect(screen.getByText("Skills (1)")).toBeInTheDocument());
    fireEvent.click(screen.getByText("Skills (1)"));

    expect(screen.getByText("shipit")).toBeInTheDocument();
    expect(screen.getByText("release checklist")).toBeInTheDocument();
    expect(screen.queryByText(/1\. tag/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByText(/show SKILL\.md/));
    expect(screen.getByText(/1\. tag/)).toBeInTheDocument();
  });
});

// RTL coverage behind the guard's substring-only floor.
it("ExtensionsPanel renders as a labeled dialog and closes on Escape", async () => {
  const onClose = vi.fn();
  render(<ExtensionsPanel cwd="/repo" onClose={onClose} />);
  await waitFor(() => expect(screen.getByText(/Nothing queued for this project/)).toBeInTheDocument());
  expect(screen.getByRole("dialog")).toHaveAttribute("aria-modal", "true");
  fireEvent.keyDown(window, { key: "Escape" });
  expect(onClose).toHaveBeenCalled();
});
