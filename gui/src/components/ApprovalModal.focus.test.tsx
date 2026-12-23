import { describe, it, expect, vi } from "vitest";
import { render, fireEvent, act } from "@testing-library/react";
import { ApprovalModal } from "./ApprovalModal";

vi.mock("../bridge/commands", () => ({ approvalPreview: vi.fn().mockResolvedValue([]) }));

const req = {
  tool_name: "bash",
  arguments: JSON.stringify({ command: "cargo test" }),
  reason: "outside project",
  cacheable: true,
  directory_cacheable: false,
  file_cacheable: false,
  parent_dir_cacheable: false,
  binary_candidate: "cargo",
  glob_candidate: null,
  meta: { destructive: false, editable_field: "command", prose_field: null, hidden_fields: [], hunk_selectable: false },
};

// A background tab's approval modal stays mounted (display:none)
// and its window-level Escape listener denies the call when the user presses
// Escape anywhere else — e.g. dismissing the slash menu in another tab's composer.
describe("ApprovalModal Escape scope", () => {
  it("Escape typed in another tab's composer does not deny a hidden tab's approval", () => {
    const onDecide = vi.fn();
    const { getByTestId } = render(
      <div>
        <div style={{ display: "none" }} data-testid="tab-a">
          <ApprovalModal cwd="/tmp" req={req} onDecide={onDecide} />
        </div>
        <div data-testid="tab-b">
          <textarea data-testid="composer-b" />
        </div>
      </div>,
    );
    const composer = getByTestId("composer-b");
    composer.focus();
    fireEvent.keyDown(composer, { key: "Escape" });
    expect(onDecide).not.toHaveBeenCalled();
  });
});

// An approval that arrives while the user is typing moves focus
// onto Approve 50 ms later (useFocusTrap + data-autofocus). Enter is a newline
// in the composer (Shift+Enter sends), so the user's next Enter activates
// Approve on a call they never read.
describe("ApprovalModal focus on arrival", () => {
  it("does not move a typing user's focus onto Approve", () => {
    vi.useFakeTimers();
    try {
      const composer = document.createElement("textarea");
      document.body.appendChild(composer);
      composer.focus();
      expect(document.activeElement).toBe(composer);

      const { getByText } = render(<ApprovalModal cwd="/tmp" req={req} onDecide={vi.fn()} />);
      act(() => { vi.advanceTimersByTime(60); });

      const approve = getByText("Approve").closest("button");
      expect(document.activeElement).not.toBe(approve);
      composer.remove();
    } finally {
      vi.useRealTimers();
    }
  });
});

