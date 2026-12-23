import { describe, it, expect } from "vitest";
import { MONO_FONT_FAMILY, MONO_FONT_VAR, installMonoFontVar } from "./fonts";

describe("monospace font stack", () => {
  it("names faces and keeps the bare generic last", () => {
    const families = MONO_FONT_FAMILY.split(",").map((f) => f.trim());

    expect(families[families.length - 1]).toBe("monospace");
    // A leading generic is the hazard: WebKitGTK resolves it through fontconfig
    // to a face that can report zero ascent/descent, and every box sized from
    // font metrics then collapses (a 4px search pill, a blank terminal pane).
    expect(families[0]).not.toBe("monospace");
    expect(families).toContain("'DejaVu Sans Mono'");
    expect(families).toContain("'Adwaita Mono'");
  });

  it("pins the custom property the inline styles ask for", () => {
    // ~120 inline styles spell var(--ui-mono) out; renaming the constant
    // without them would silently fall back to the inherited UI font.
    expect(MONO_FONT_VAR).toBe("--ui-mono");
  });

  it("publishes the stack as the custom property", () => {
    const root = document.createElement("div");

    installMonoFontVar(root);

    expect(root.style.getPropertyValue("--ui-mono")).toBe(MONO_FONT_FAMILY);
  });
});
