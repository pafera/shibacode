import { describe, it, expect } from "vitest";
import {
  clampSidebarWidth,
  pxToPercent,
  percentToPx,
  computePeekWidth,
  SIDEBAR_MAX,
  SIDEBAR_SNAP,
} from "./sidebar";

describe("clampSidebarWidth", () => {
  it("clamps to the max width", () => {
    expect(clampSidebarWidth(500)).toBe(SIDEBAR_MAX);
    expect(clampSidebarWidth(401)).toBe(SIDEBAR_MAX);
  });

  it("snaps to 0 below the snap threshold", () => {
    expect(clampSidebarWidth(0)).toBe(0);
    expect(clampSidebarWidth(30)).toBe(0);
    expect(clampSidebarWidth(SIDEBAR_SNAP - 1)).toBe(0);
  });

  it("keeps values at or above the snap threshold", () => {
    expect(clampSidebarWidth(SIDEBAR_SNAP)).toBe(SIDEBAR_SNAP);
    expect(clampSidebarWidth(220)).toBe(220);
  });

  it("never returns a negative width", () => {
    expect(clampSidebarWidth(-50)).toBe(0);
  });
});

describe("pxToPercent / percentToPx", () => {
  it("converts px to a rounded percentage", () => {
    expect(pxToPercent(240, 1200)).toBe(20);
    expect(pxToPercent(0, 1200)).toBe(0);
  });

  it("clamps percentage to [0, 100]", () => {
    expect(pxToPercent(5000, 1200)).toBe(100);
    expect(pxToPercent(-100, 1200)).toBe(0);
  });

  it("guards against a zero window width", () => {
    expect(pxToPercent(100, 0)).toBe(100);
  });

  it("round-trips a typical width", () => {
    const px = percentToPx(pxToPercent(220, 1200), 1200);
    // Rounding to whole percent costs a few px at most.
    expect(Math.abs(px - 220)).toBeLessThanOrEqual(6);
  });

  it("clamps percentToPx to the max width", () => {
    expect(percentToPx(100, 5000)).toBe(SIDEBAR_MAX);
    expect(percentToPx(0, 1200)).toBe(0);
  });
});

describe("computePeekWidth", () => {
  it("uses the last open width when it exceeds 20% of the window", () => {
    expect(computePeekWidth(300, 1000)).toBe(300);
  });

  it("falls back to 20% of the window when the last width is small", () => {
    expect(computePeekWidth(50, 1000)).toBe(200);
  });
});
