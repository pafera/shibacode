import { vi } from "vitest";

const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: any[]) => invokeMock(...a) }));

import { render, fireEvent, waitFor, screen } from "@testing-library/react";
import { LspPanel } from "./LspPanel";

beforeEach(() => {
  invokeMock.mockReset();
  invokeMock.mockImplementation((cmd: string) => {
    if (cmd === "list_lsp_languages") return Promise.resolve([]);
    return Promise.resolve(undefined);
  });
});

describe("LspPanel", () => {
  it("renders as a labeled dialog", async () => {
    render(<LspPanel onClose={vi.fn()} />);
    await waitFor(() => expect(screen.getByRole("dialog")).toBeInTheDocument());
    expect(screen.getByRole("dialog")).toHaveAttribute("aria-modal", "true");
  });

  // RTL coverage behind the guard's substring-only floor.
  it("closes on Escape", async () => {
    const onClose = vi.fn();
    render(<LspPanel onClose={onClose} />);
    await waitFor(() => expect(screen.getByRole("dialog")).toBeInTheDocument());
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });
});
