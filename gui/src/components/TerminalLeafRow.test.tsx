import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import TerminalLeafRow from "./TerminalLeafRow";
import { terminalPtyRegistry } from "../lib/terminalStatus";

const h = vi.hoisted(() => ({
  status: { command: null as string | null, cwd: "/p/shibacode" },
  calls: [] as string[],
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (cmd: string) => {
    h.calls.push(cmd);
    return cmd === "pty_status" ? { ...h.status } : null;
  }),
}));

function props(overrides?: Partial<Parameters<typeof TerminalLeafRow>[0]>) {
  return {
    tabId: "term-1",
    cwd: "/p/shibacode",
    isActive: false,
    isHovered: false,
    onHover: vi.fn(),
    onLeave: vi.fn(),
    onActivate: vi.fn(),
    ...overrides,
  };
}

describe("TerminalLeafRow", () => {
  beforeEach(() => {
    h.status = { command: null, cwd: "/p/shibacode" };
    h.calls = [];
    terminalPtyRegistry.clear();
    terminalPtyRegistry.set("term-1", () => 7);
  });

  it("shows the command running in the terminal", async () => {
    h.status = { command: "cargo", cwd: "/p/shibacode" };
    render(<TerminalLeafRow {...props()} />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Activate terminal: cargo" })).toBeVisible();
    });
  });

  it("shows the current directory when the shell is idle", async () => {
    h.status = { command: null, cwd: "/p/shibacode/src" };
    render(<TerminalLeafRow {...props()} />);

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Activate terminal: /p/shibacode/src" }),
      ).toBeVisible();
    });
  });

  it("falls back to the spawn cwd before the pty id is known", () => {
    terminalPtyRegistry.clear();
    render(<TerminalLeafRow {...props({ cwd: "/p/other" })} />);

    expect(screen.getByRole("button", { name: "Activate terminal: /p/other" })).toBeVisible();
    expect(h.calls).not.toContain("pty_status");
  });

  it("clicking activates the tab", () => {
    const onActivate = vi.fn();
    render(<TerminalLeafRow {...props({ onActivate })} />);

    fireEvent.click(screen.getByRole("button", { name: /Activate terminal:/ }));
    expect(onActivate).toHaveBeenCalledTimes(1);
  });

  it("marks the active terminal with aria-current", () => {
    const { container } = render(<TerminalLeafRow {...props({ isActive: true })} />);
    expect(container.firstElementChild).toHaveAttribute("aria-current", "true");
  });
});
