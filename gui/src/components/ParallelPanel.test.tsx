import { vi } from "vitest";

const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: any[]) => invokeMock(...a) }));

import { render, fireEvent, waitFor, screen } from "@testing-library/react";
import { ParallelPanel } from "./ParallelPanel";

beforeEach(() => {
  invokeMock.mockReset();
  invokeMock.mockImplementation((cmd: string) => {
    if (cmd === "get_parallel_settings")
      return Promise.resolve({
        subagents: 2, subagents_source: "built-in default",
        goals: 1, goals_source: "built-in default",
        tools: 3, tools_source: "built-in default",
      });
    return Promise.resolve(undefined);
  });
});

describe("ParallelPanel", () => {
  it("renders as a labeled dialog", async () => {
    render(<ParallelPanel sessionId="s1" cwd="/p" onApplied={vi.fn()} onClose={vi.fn()} />);
    await waitFor(() => expect(screen.getByRole("dialog")).toBeInTheDocument());
    expect(screen.getByRole("dialog")).toHaveAttribute("aria-modal", "true");
  });

  // RTL coverage behind the guard's substring-only floor.
  it("closes on Escape", async () => {
    const onClose = vi.fn();
    render(<ParallelPanel sessionId="s1" cwd="/p" onApplied={vi.fn()} onClose={onClose} />);
    await waitFor(() => expect(screen.getByRole("dialog")).toBeInTheDocument());
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });
});
