import { describe, it, expect } from "vitest";
import { zoomVh, zoomVw } from "./viewportUnits";

describe("zoom-corrected viewport units", () => {
  it("divides the viewport unit by --ui-scale so zoom does not scale it twice", () => {
    expect(zoomVh(0.5)).toBe("calc(100vh / var(--ui-scale, 1) * 0.5)");
    expect(zoomVw(0.9)).toBe("calc(100vw / var(--ui-scale, 1) * 0.9)");
  });

  it("keeps the fallback at 1 so an unset variable behaves as 100% zoom", () => {
    expect(zoomVh(1)).toContain("var(--ui-scale, 1)");
    expect(zoomVw(0)).toBe("calc(100vw / var(--ui-scale, 1) * 0)");
  });
});
