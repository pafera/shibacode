import { vi } from "vitest";

const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: any[]) => invokeMock(...a) }));

import { render, fireEvent, waitFor } from "@testing-library/react";
import { BranchPanel } from "./BranchPanel";

const BRANCHES = [
  { branch_id: "main", tip_id: "aaaaaaaa-1111", message_count: 4, is_active: true, preview: "active tip text" },
  { branch_id: "alt", tip_id: "bbbbbbbb-2222", message_count: 2, is_active: false, preview: "other tip text" },
];

beforeEach(() => {
  invokeMock.mockReset();
  invokeMock.mockImplementation((cmd: string) => {
    if (cmd === "list_branches") return Promise.resolve(BRANCHES);
    if (cmd === "switch_branch")
      return Promise.resolve({ text: "switched branch", level: "success" });
    return Promise.resolve(undefined);
  });
});

describe("BranchPanel", () => {
  it("lists branches from list_branches", async () => {
    const { findByText } = render(
      <BranchPanel sessionId="s1" path="/p/s1.json" busy={false} onSwitched={() => {}} onClose={() => {}} />
    );
    expect(await findByText("other tip text")).toBeTruthy();
    expect(await findByText(/main/)).toBeTruthy();
  });

  it("switches to a non-active branch by its tip_id", async () => {
    const onSwitched = vi.fn();
    const onClose = vi.fn();
    const { findByText } = render(
      <BranchPanel sessionId="s1" path="/p/s1.json" busy={false} onSwitched={onSwitched} onClose={onClose} />
    );
    fireEvent.click(await findByText("other tip text"));

    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith(
        "switch_branch",
        expect.objectContaining({ sessionId: "s1", nodeId: "bbbbbbbb-2222" })
      )
    );
    await waitFor(() => expect(onSwitched).toHaveBeenCalled());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("does not switch when the active branch is clicked", async () => {
    const { findByText } = render(
      <BranchPanel sessionId="s1" path="/p/s1.json" busy={false} onSwitched={() => {}} onClose={() => {}} />
    );
    fireEvent.click(await findByText("active tip text"));
    // Give any (erroneous) async switch a chance to fire.
    await new Promise((r) => setTimeout(r, 0));
    expect(invokeMock).not.toHaveBeenCalledWith("switch_branch", expect.anything());
  });

  it("does not switch while a turn is busy", async () => {
    const { findByText } = render(
      <BranchPanel sessionId="s1" path="/p/s1.json" busy={true} onSwitched={() => {}} onClose={() => {}} />
    );
    fireEvent.click(await findByText("other tip text"));
    await new Promise((r) => setTimeout(r, 0));
    expect(invokeMock).not.toHaveBeenCalledWith("switch_branch", expect.anything());
  });

  it("does not switch when there is no live session", async () => {
    const { findByText } = render(
      <BranchPanel sessionId={null} path="/p/s1.json" busy={false} onSwitched={() => {}} onClose={() => {}} />
    );
    // The list still loads (a pure disk read), but switching is gated off.
    fireEvent.click(await findByText("other tip text"));
    await new Promise((r) => setTimeout(r, 0));
    expect(invokeMock).not.toHaveBeenCalledWith("switch_branch", expect.anything());
  });
});

// RTL coverage behind the guard's substring-only floor.
it("renders as a labeled dialog and closes on Escape", async () => {
  const onClose = vi.fn();
  const { findByText, getByRole } = render(
    <BranchPanel sessionId="s1" path="/p/s1.json" busy={false} onSwitched={() => {}} onClose={onClose} />
  );
  await findByText(/main/);
  expect(getByRole("dialog")).toHaveAttribute("aria-modal", "true");
  fireEvent.keyDown(window, { key: "Escape" });
  expect(onClose).toHaveBeenCalled();
});
