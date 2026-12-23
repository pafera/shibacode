import { describe, it, expect } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { useFocusTrap } from "./useFocusTrap";

/** Minimal stand-in for a modal: the hook only needs a container ref. */
function Dialog({ children }: { children: React.ReactNode }) {
  const ref = useFocusTrap(true);
  return <div ref={ref}>{children}</div>;
}

describe("useFocusTrap", () => {
  it("focuses the first focusable child when nothing is marked", async () => {
    render(
      <Dialog>
        <button>First</button>
        <button>Second</button>
      </Dialog>,
    );
    await waitFor(() => expect(screen.getByText("First")).toHaveFocus());
  });

  // The bug this exists to prevent: `TrustedDirsModal` leads with a "+ Add"
  // button and closes with "Close", so DOM order put Enter on "+ Add" —
  // pressing Enter opened the add-directory form instead of dismissing the
  // dialog. Marking the primary action is what makes Enter mean "confirm".
  it("prefers [data-autofocus] over DOM order", async () => {
    render(
      <Dialog>
        <button>+ Add</button>
        <button data-autofocus>Close</button>
      </Dialog>,
    );
    await waitFor(() => expect(screen.getByText("Close")).toHaveFocus());
  });

  it("restores focus to the previously focused element on unmount", async () => {
    render(<button>Opener</button>);
    const opener = screen.getByText("Opener");
    opener.focus();

    const { unmount } = render(
      <Dialog>
        <button data-autofocus>Close</button>
      </Dialog>,
    );
    await waitFor(() => expect(screen.getByText("Close")).toHaveFocus());

    unmount();
    expect(opener).toHaveFocus();
  });
});
