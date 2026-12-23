import { describe, it, expect } from "vitest";
import {
  MAX_RATIO,
  MIN_RATIO,
  allTabIds,
  clampRatio,
  collectRects,
  findPane,
  firstPaneId,
  makePane,
  paneIds,
  paneOfTab,
  removePane,
  replacePane,
  siblingPaneId,
  type LayoutNode,
  type SplitNode,
} from "./layout";

function split(
  id: string,
  dir: "row" | "column",
  first: LayoutNode,
  second: LayoutNode,
  ratio = 0.5,
): SplitNode {
  return { kind: "split", id, dir, ratio, first, second };
}

// one ─┬─ two
//      └─ three (stacked under the right half)
const nested = split(
  "s1",
  "row",
  makePane("one", ["a"], "a"),
  split("s2", "column", makePane("two", ["b"], "b"), makePane("three", ["c"], "c")),
);

describe("clampRatio", () => {
  it("keeps a sane ratio and clamps the extremes", () => {
    expect(clampRatio(0.5)).toBe(0.5);
    expect(clampRatio(0.01)).toBe(MIN_RATIO);
    expect(clampRatio(0.99)).toBe(MAX_RATIO);
  });

  it("falls back to half for a non-finite ratio", () => {
    expect(clampRatio(NaN)).toBe(0.5);
    expect(clampRatio(Infinity)).toBe(0.5);
  });
});

describe("tree queries", () => {
  it("lists pane ids in visual order", () => {
    expect(paneIds(nested)).toEqual(["one", "two", "three"]);
    expect(firstPaneId(nested)).toBe("one");
  });

  it("finds a pane by id and a tab by id", () => {
    expect(findPane(nested, "three")?.tabIds).toEqual(["c"]);
    expect(findPane(nested, "nope")).toBeNull();
    expect(paneOfTab(nested, "b")?.id).toBe("two");
    expect(paneOfTab(nested, "zzz")).toBeNull();
    expect(allTabIds(nested)).toEqual(["a", "b", "c"]);
  });

  it("reports the pane that survives a removal", () => {
    expect(siblingPaneId(nested, "one")).toBe("two");
    expect(siblingPaneId(nested, "two")).toBe("three");
    expect(siblingPaneId(makePane("solo"), "solo")).toBeNull();
  });
});

describe("removePane", () => {
  it("collapses the parent split into the surviving sibling", () => {
    const after = removePane(nested, "one")!;
    expect(after.kind).toBe("split");
    expect(paneIds(after)).toEqual(["two", "three"]);
    // The surviving subtree keeps its own shape, not a wrapper split.
    expect(after).toEqual(nested.kind === "split" ? nested.second : null);
  });

  it("returns the sibling itself when the root collapses", () => {
    const twoPane = split("s", "row", makePane("a"), makePane("b"));
    const after = removePane(twoPane, "b")!;
    expect(after.kind).toBe("pane");
    expect(firstPaneId(after)).toBe("a");
  });

  it("returns null when the only pane is removed", () => {
    expect(removePane(makePane("solo"), "solo")).toBeNull();
  });
});

describe("replacePane", () => {
  it("can wrap a pane in a new split without touching the rest", () => {
    const next = replacePane(nested, "two", (p) =>
      split("s3", "row", p, makePane("four", ["d"], "d")),
    );
    expect(paneIds(next)).toEqual(["one", "two", "four", "three"]);
    expect(paneOfTab(next, "b")?.id).toBe("two");
  });
});

describe("collectRects", () => {
  it("splits the root box by ratio, recursively", () => {
    const { panes, dividers } = collectRects(nested);
    expect(panes.get("one")).toEqual({ x: 0, y: 0, w: 0.5, h: 1 });
    expect(panes.get("two")).toEqual({ x: 0.5, y: 0, w: 0.5, h: 0.5 });
    expect(panes.get("three")).toEqual({ x: 0.5, y: 0.5, w: 0.5, h: 0.5 });
    expect(dividers).toHaveLength(2);
    expect(dividers[0]).toMatchObject({ splitId: "s1", dir: "row", x: 0.5, y: 0 });
    expect(dividers[1]).toMatchObject({ splitId: "s2", dir: "column", x: 0.5, y: 0.5 });
  });

  it("carries the split's own box so a drag can compute the new ratio", () => {
    const { dividers } = collectRects(nested);
    expect(dividers[0].rect).toEqual({ x: 0, y: 0, w: 1, h: 1 });
    expect(dividers[1].rect).toEqual({ x: 0.5, y: 0, w: 0.5, h: 1 });
  });

  it("handles a single pane", () => {
    const { panes, dividers } = collectRects(makePane("solo"));
    expect(panes.get("solo")).toEqual({ x: 0, y: 0, w: 1, h: 1 });
    expect(dividers).toEqual([]);
  });
});
