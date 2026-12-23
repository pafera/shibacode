import { describe, it, expect } from "vitest";
import { firstLines } from "./preview";

describe("firstLines", () => {
  it("returns the whole string when there are fewer than n lines", () => {
    expect(firstLines("only one", 2)).toEqual({ preview: "only one", truncated: false });
  });

  it("does not flag exactly n lines as truncated", () => {
    expect(firstLines("a\nb", 2)).toEqual({ preview: "a\nb", truncated: false });
  });

  it("ignores a single trailing newline when counting", () => {
    // Two content lines plus a trailing newline must not read as 3 lines.
    expect(firstLines("a\nb\n", 2)).toEqual({ preview: "a\nb", truncated: false });
  });

  it("truncates and flags when there are more than n lines", () => {
    expect(firstLines("a\nb\nc\nd", 2)).toEqual({ preview: "a\nb", truncated: true });
  });

  it("handles the empty string", () => {
    expect(firstLines("", 2)).toEqual({ preview: "", truncated: false });
  });
});
