import { lastOutputLine, formatTabStatus } from "./tabStatus";

describe("lastOutputLine", () => {
  it("returns the last non-empty line, trimmed", () => {
    expect(lastOutputLine("first\n\n  second  \n")).toBe("second");
  });

  it("returns empty string for blank text", () => {
    expect(lastOutputLine("   \n\t\n")).toBe("");
  });

  it("truncates to max with an ellipsis", () => {
    const out = lastOutputLine("x".repeat(100), 10);
    expect(out).toHaveLength(10);
    expect(out.endsWith("…")).toBe(true);
  });

  it("keeps unicode intact when truncating", () => {
    expect(lastOutputLine("日本語のテキストです", 4)).toBe("日本語…");
  });
});

describe("formatTabStatus", () => {
  it("is empty when there is no status", () => {
    expect(formatTabStatus(null)).toBe("");
    expect(formatTabStatus({ line: "", done: 0, total: 0 })).toBe("");
  });

  it("appends task counts when a plan exists", () => {
    expect(formatTabStatus({ line: "writing files", done: 2, total: 5 })).toBe(
      "writing files (2/5 tasks)",
    );
  });

  it("shows counts alone when there is no output line", () => {
    expect(formatTabStatus({ line: "", done: 0, total: 3 })).toBe("(0/3 tasks)");
  });
});
