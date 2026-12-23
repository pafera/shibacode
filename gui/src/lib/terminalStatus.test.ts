import { describe, expect, it } from "vitest";
import { terminalLeafLabel } from "./terminalStatus";

describe("terminalLeafLabel", () => {
  it("prefers the running command", () => {
    expect(terminalLeafLabel({ command: "cargo", cwd: "/p/shibacode" }, "/p")).toBe("cargo");
  });

  it("falls back to the shell's cwd when idle", () => {
    expect(terminalLeafLabel({ command: null, cwd: "/p/shibacode/src" }, "/p")).toBe(
      "/p/shibacode/src",
    );
  });

  it("falls back to the spawn cwd before the first status reply", () => {
    expect(terminalLeafLabel(null, "/p/shibacode")).toBe("/p/shibacode");
  });

  it("treats an empty command as idle", () => {
    expect(terminalLeafLabel({ command: "", cwd: "/p" }, "/x")).toBe("/p");
  });

  it("treats an empty cwd as unknown", () => {
    expect(terminalLeafLabel({ command: null, cwd: "" }, "/x")).toBe("/x");
  });
});
