import { vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

import { render, fireEvent, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ReviewPanel, diffLines, groupRowsByHunk } from "./ReviewPanel";
import type { DiffLine } from "./ReviewPanel";
import type { Review, ReviewHunk } from "../types";

describe("diffLines", () => {
  it("marks an added line and keeps the surrounding equal lines", () => {
    const rows = diffLines("a\nb\n", "a\nX\nb\n");
    expect(rows.map((r) => r.tag + r.text)).toEqual([" a", "+X", " b"]);
  });

  it("marks a removed line", () => {
    const rows = diffLines("a\nb\nc\n", "a\nc\n");
    expect(rows.map((r) => r.tag + r.text)).toEqual([" a", "-b", " c"]);
  });

  it("renders a replacement as removal then addition", () => {
    const rows = diffLines("one\ntwo\n", "one\nTWO\n");
    expect(rows.map((r) => r.tag + r.text)).toEqual([" one", "-two", "+TWO"]);
  });

  it("treats an empty before as an all-added file", () => {
    const rows = diffLines("", "x\ny\n");
    expect(rows.every((r) => r.tag === "+")).toBe(true);
    expect(rows).toHaveLength(2);
  });

  it("treats an empty after as an all-removed file", () => {
    const rows = diffLines("x\ny\n", "");
    expect(rows.every((r) => r.tag === "-")).toBe(true);
    expect(rows).toHaveLength(2);
  });

  it("emits nothing for identical content", () => {
    expect(diffLines("same\n", "same\n")).toEqual([{ tag: " ", text: "same" }]);
  });

  it("does not lose trailing lines when the sync window is exceeded", () => {
    const before = Array.from({ length: 300 }, (_, i) => `a${i}`).join("\n");
    const after = Array.from({ length: 300 }, (_, i) => `b${i}`).join("\n");
    const rows = diffLines(before, after);
    expect(rows.filter((r) => r.tag === "-")).toHaveLength(300);
    expect(rows.filter((r) => r.tag === "+")).toHaveLength(300);
  });
});

const REVIEW: Review = {
  files: [
    { path: "src/lib.rs", kind: "M", before: "a\n", after: "b\n", binary: false, added: 1, removed: 1,
      hunks: [{ header: "@@ -1,1 +1,1 @@", after_start: 0, after_end: 1, added: 1, removed: 1 }] },
  ],
};

describe("ReviewPanel undo", () => {
  it("offers undo on a read-only diff and runs it only after confirmation", async () => {
    const onUndo = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();
    const { getByText } = render(
      <ReviewPanel review={REVIEW} cwd="/p" onDone={() => {}} onClose={onClose} onUndo={onUndo} />
    );

    fireEvent.click(getByText("Undo last turn")); // first click arms, doesn't revert
    expect(onUndo).not.toHaveBeenCalled();

    fireEvent.click(getByText("Confirm undo"));
    await waitFor(() => expect(onUndo).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("hides undo while a commit is pending", () => {
    const { queryByText } = render(
      <ReviewPanel
        review={{ ...REVIEW, confirm: "commit", message: "msg" }}
        cwd="/p"
        onDone={() => {}}
        onClose={() => {}}
        onUndo={vi.fn()}
      />
    );
    expect(queryByText("Undo last turn")).toBeNull();
    expect(queryByText("Commit")).not.toBeNull();
  });

  it("omits undo entirely when no handler is supplied", () => {
    const { queryByText } = render(
      <ReviewPanel review={REVIEW} cwd="/p" onDone={() => {}} onClose={() => {}} />
    );
    expect(queryByText("Undo last turn")).toBeNull();
  });
});

describe("groupRowsByHunk", () => {
  const rows: DiffLine[] = [
    { tag: " ", text: "ctx0" },
    { tag: "-", text: "old1" },
    { tag: "+", text: "new1" },
    { tag: " ", text: "ctx2" },
    { tag: " ", text: "gap" },
    { tag: " ", text: "gap2" },
    { tag: " ", text: "ctx3" },
    { tag: "+", text: "new4" },
    { tag: " ", text: "ctx5" },
  ];
  // Two hunks on the `after` axis: lines 0..3 and 5..8.
  const hunks: ReviewHunk[] = [
    { header: "@@ -1,3 +1,3 @@", after_start: 0, after_end: 3, added: 1, removed: 1 },
    { header: "@@ -6,2 +6,3 @@", after_start: 5, after_end: 8, added: 1, removed: 0 },
  ];

  it("puts every row in the hunk that actually covers it", () => {
    const groups = groupRowsByHunk(rows, hunks);
    const labelled = groups.filter((g) => g.hunkIndex !== undefined);
    expect(labelled).toHaveLength(2);
    expect(labelled[0].hunkIndex).toBe(0);
    expect(labelled[0].rows.map((r) => r.text)).toEqual(["ctx0", "old1", "new1", "ctx2"]);
    expect(labelled[1].hunkIndex).toBe(1);
    expect(labelled[1].rows.map((r) => r.text)).toEqual(["ctx3", "new4", "ctx5"]);
  });

  it("keeps rows between hunks visible but unlabelled", () => {
    const groups = groupRowsByHunk(rows, hunks);
    const between = groups.filter((g) => g.hunkIndex === undefined);
    expect(between.flatMap((g) => g.rows.map((r) => r.text))).toEqual(["gap", "gap2"]);
    // Nothing is dropped from the display.
    const shown = groups.reduce((n, g) => n + g.rows.length, 0);
    expect(shown).toBe(rows.length);
  });

  it("a removal consumes no after-line, so it lands with the line that follows", () => {
    const only: DiffLine[] = [
      { tag: "-", text: "gone" },
      { tag: " ", text: "kept" },
    ];
    const groups = groupRowsByHunk(only, [
      { header: "@@", after_start: 0, after_end: 1, added: 0, removed: 1 },
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0].hunkIndex).toBe(0);
  });

  it("falls back to one unlabelled group when the backend sent no hunks", () => {
    const groups = groupRowsByHunk(rows, []);
    expect(groups).toHaveLength(1);
    expect(groups[0].hunk).toBeUndefined();
    expect(groups[0].rows).toHaveLength(rows.length);
    expect(groupRowsByHunk([], [])).toEqual([]);
  });
});

describe("ReviewPanel per-hunk revert", () => {
  it("offers Revert hunk on a read-only diff and calls the backend", async () => {
    const { invoke } = await import("@tauri-apps/api/core");
    (invoke as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      text: "reverted 1 hunk in src/lib.rs — 0 hunk(s) remain",
      level: "success",
    });
    const onDone = vi.fn();
    const { getByText } = render(
      <ReviewPanel review={REVIEW} cwd="/p" onDone={onDone} onClose={() => {}} />
    );
    fireEvent.click(getByText("Revert hunk"));
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("revert_hunk", { cwd: "/p", path: "src/lib.rs", hunk: 0 })
    );
    expect(onDone).toHaveBeenCalled();
  });

  /// While a commit is pending, the review IS the approval — reverting under
  /// it would mean approving one change set and committing another.
  it("hides Revert hunk while a commit is pending", () => {
    const pending: Review = { ...REVIEW, confirm: "commit", message: "msg" };
    const { queryByText } = render(
      <ReviewPanel review={pending} cwd="/p" onDone={() => {}} onClose={() => {}} />
    );
    expect(queryByText("Revert hunk")).toBeNull();
  });
});

// RTL coverage behind the guard's substring-only floor.
it("ReviewPanel renders as a labeled dialog and closes on Escape", () => {
  const onClose = vi.fn();
  const { getByRole } = render(<ReviewPanel review={REVIEW} cwd="/p" onDone={() => {}} onClose={onClose} />);
  expect(getByRole("dialog")).toHaveAttribute("aria-modal", "true");
  fireEvent.keyDown(window, { key: "Escape" });
  expect(onClose).toHaveBeenCalled();
});
