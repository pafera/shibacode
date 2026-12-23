import { describe, it, expect } from "vitest";
import { diffLines } from "./diff";

describe("diffLines", () => {
  it("reports identical input as all-equal", () => {
    expect(diffLines("a\nb", "a\nb")).toEqual([
      { kind: "equal", left: "a", right: "a" },
      { kind: "equal", left: "b", right: "b" },
    ]);
  });

  it("pairs a one-line replacement on the same row", () => {
    expect(diffLines("hello\nworld", "hello\nrust")).toEqual([
      { kind: "equal", left: "hello", right: "hello" },
      { kind: "replace", left: "world", right: "rust" },
    ]);
  });

  it("renders a pure addition with a null left side", () => {
    expect(diffLines("a", "a\nb")).toEqual([
      { kind: "equal", left: "a", right: "a" },
      { kind: "add", left: null, right: "b" },
    ]);
  });

  it("renders a pure removal with a null right side", () => {
    expect(diffLines("a\nb", "a")).toEqual([
      { kind: "equal", left: "a", right: "a" },
      { kind: "remove", left: "b", right: null },
    ]);
  });

  it("treats an empty old string as all additions", () => {
    expect(diffLines("", "x\ny")).toEqual([
      { kind: "add", left: null, right: "x" },
      { kind: "add", left: null, right: "y" },
    ]);
  });

  it("treats an empty new string as all removals", () => {
    expect(diffLines("x\ny", "")).toEqual([
      { kind: "remove", left: "x", right: null },
      { kind: "remove", left: "y", right: null },
    ]);
  });

  it("handles a mix of equal and changed lines", () => {
    const rows = diffLines("keep\nold1\nold2\ntail", "keep\nnew1\ntail");
    expect(rows).toEqual([
      { kind: "equal", left: "keep", right: "keep" },
      { kind: "replace", left: "old1", right: "new1" },
      { kind: "remove", left: "old2", right: null },
      { kind: "equal", left: "tail", right: "tail" },
    ]);
  });
});
