import { beforeEach, describe, expect, it } from "vitest";
import {
  DOCK_PANEL_META,
  axisOfEdge,
  clampDockSize,
  clampStripSize,
  computeDockLayout,
  defaultDockPrefs,
  edgeAtPoint,
  edgeDropRect,
  isSideEdge,
  loadDockPref,
  loadDockPrefs,
  panelsOnEdge,
  saveDockPref,
  stripWidth,
  type DockPrefs,
} from "./dock";

beforeEach(() => localStorage.clear());

const prefs = (over: Partial<DockPrefs> = {}): DockPrefs => ({
  ...defaultDockPrefs(),
  ...over,
});

describe("edge geometry", () => {
  it("maps left/right to the x axis and top/bottom to the y axis", () => {
    expect(axisOfEdge("left")).toBe("x");
    expect(axisOfEdge("right")).toBe("x");
    expect(axisOfEdge("top")).toBe("y");
    expect(axisOfEdge("bottom")).toBe("y");
  });

  it("picks the nearest edge within the drop zone and nothing in the middle", () => {
    // 1000x800 window: zone is 200 x 160.
    expect(edgeAtPoint(10, 400, 1000, 800)).toBe("left");
    expect(edgeAtPoint(990, 400, 1000, 800)).toBe("right");
    expect(edgeAtPoint(500, 10, 1000, 800)).toBe("top");
    expect(edgeAtPoint(500, 790, 1000, 800)).toBe("bottom");
    expect(edgeAtPoint(500, 400, 1000, 800)).toBeNull();
    // A top-left corner goes to the closer of the two edges.
    expect(edgeAtPoint(20, 5, 1000, 800)).toBe("top");
    expect(edgeAtPoint(5, 20, 1000, 800)).toBe("left");
  });

  it("treats a zero-sized window as no target", () => {
    expect(edgeAtPoint(0, 0, 0, 0)).toBeNull();
  });

  it("calls the left and right edges side edges — the ones whose contents reorient", () => {
    expect(isSideEdge("left")).toBe(true);
    expect(isSideEdge("right")).toBe(true);
    expect(isSideEdge("top")).toBe(false);
    expect(isSideEdge("bottom")).toBe(false);
  });

  it("lays each drop zone along its edge", () => {
    expect(edgeDropRect("left", 1000, 800)).toEqual({ left: 0, top: 0, width: 200, height: 800 });
    expect(edgeDropRect("right", 1000, 800)).toEqual({ left: 800, top: 0, width: 200, height: 800 });
    expect(edgeDropRect("top", 1000, 800)).toEqual({ left: 0, top: 0, width: 1000, height: 160 });
    expect(edgeDropRect("bottom", 1000, 800)).toEqual({ left: 0, top: 640, width: 1000, height: 160 });
  });
});

describe("size clamping and persistence", () => {
  it("clamps to the minimum and 80% of the axis", () => {
    expect(clampDockSize(10, 1000, 64)).toBe(64);
    expect(clampDockSize(10_000, 1000, 64)).toBe(800);
    expect(clampDockSize(320.6, 1000, 64)).toBe(321);
  });

  it("round-trips a pref and rejects junk", () => {
    saveDockPref("browser", { edge: "left", sizePx: 400 });
    expect(loadDockPref("browser")).toEqual({ edge: "left", sizePx: 400 });

    localStorage.setItem("shibacode.dock.browser", "not json");
    expect(loadDockPref("browser")).toEqual({ edge: "right", sizePx: null });

    localStorage.setItem("shibacode.dock.browser", JSON.stringify({ edge: "diagonal", sizePx: 5 }));
    expect(loadDockPref("browser")).toEqual({ edge: "right", sizePx: null });

    localStorage.setItem("shibacode.dock.browser", JSON.stringify({ edge: "left", sizePx: 10 }));
    expect(loadDockPref("browser")).toEqual({ edge: "left", sizePx: null });
  });

  it("defaults: prompt/subagents/tasks on the bottom, browser on the right", () => {
    const p = loadDockPrefs();
    expect(p.prompt).toEqual({ edge: "bottom", sizePx: null });
    expect(p.subagents.edge).toBe("bottom");
    expect(p.tasks.edge).toBe("bottom");
    expect(p.browser).toEqual({ edge: "right", sizePx: null });
  });
});

describe("strips and ordering", () => {
  it("shares the widest width across panels on one side and clamps to the largest min", () => {
    const p = prefs({
      browser: { edge: "left", sizePx: 300 },
      tasks: { edge: "left", sizePx: 500 },
    });
    expect(stripWidth(p, "left", ["browser", "tasks"])).toBe(500);
    expect(clampStripSize(10, 1000, ["browser", "tasks"])).toBe(280);
  });

  it("keeps the pre-dock bottom order: subagents, tasks, prompt", () => {
    const p = prefs();
    expect(panelsOnEdge(p, "bottom", ["prompt", "subagents", "tasks"])).toEqual([
      "subagents",
      "tasks",
      "prompt",
    ]);
  });
});

describe("computeDockLayout", () => {
  const visible = () => true;
  const none = () => undefined;

  it("places bottom panels stacked at the bottom with a divider above each", () => {
    const layout = computeDockLayout(1000, 800, prefs(), ["subagents", "tasks", "prompt"], visible, (id) =>
      id === "prompt" ? 100 : id === "tasks" ? 50 : 60,
    );
    const center = layout.center;
    // 60 + 10 + 50 + 10 + 100 = 240 of bottom chrome, no top/left/right.
    expect(center).toEqual({ left: 0, top: 0, right: 0, bottom: 240 });
    const prompt = layout.panels.find((p) => p.id === "prompt")!;
    expect(prompt).toMatchObject({ edge: "bottom", left: 0, top: 700, width: 1000, height: 100 });
    const tasks = layout.panels.find((p) => p.id === "tasks")!;
    expect(tasks.top).toBe(640);
    expect(layout.dividers.map((d) => d.id)).toEqual(["prompt", "tasks", "subagents"]);
  });

  it("places a left panel as a full-height column and insets the centre", () => {
    const p = prefs({ browser: { edge: "left", sizePx: 300 } });
    const layout = computeDockLayout(1000, 800, p, ["browser"], visible, none);
    expect(layout.panels[0]).toMatchObject({
      id: "browser",
      edge: "left",
      left: 0,
      top: 0,
      width: 300,
      height: 800,
    });
    expect(layout.center).toEqual({ left: 310, top: 0, right: 0, bottom: 0 });
    expect(layout.dividers).toHaveLength(1);
    expect(layout.dividers[0]).toMatchObject({ edge: "left", left: 300, width: 10, orientation: "vertical" });
  });

  it("caps a content-sized panel at its auto max and marks it fixed when it overflows", () => {
    const layout = computeDockLayout(1000, 800, prefs(), ["subagents"], visible, () => 900);
    const subagents = layout.panels[0];
    // 900 measured, cap is min(420px, 50% of 800) = 400.
    expect(subagents.height).toBe(400);
    expect(subagents.fixed).toBe(true);
  });

  it("leaves an explicit size alone and a small content height unfixed", () => {
    const p = prefs({ prompt: { edge: "bottom", sizePx: 222 } });
    const sized = computeDockLayout(1000, 800, p, ["prompt"], visible, none);
    expect(sized.panels[0]).toMatchObject({ height: 222, fixed: true });
    const small = computeDockLayout(1000, 800, prefs(), ["tasks"], visible, () => 40);
    expect(small.panels[0]).toMatchObject({ height: 40, fixed: false });
  });

  it("gives top panels a divider below and bottom panels one above", () => {
    const p = prefs({
      prompt: { edge: "top", sizePx: 120 },
      tasks: { edge: "bottom", sizePx: 150 },
    });
    const layout = computeDockLayout(1000, 800, p, ["prompt", "tasks"], visible, none);
    expect(layout.dividers).toEqual([
      expect.objectContaining({ id: "prompt", edge: "top", top: 120, orientation: "horizontal" }),
      expect.objectContaining({ id: "tasks", edge: "bottom", top: 640, orientation: "horizontal" }),
    ]);
    expect(layout.center.top).toBe(130);
    expect(layout.center.bottom).toBe(160);
  });

  it("keeps each panel's default natural height when it has not been measured", () => {
    const layout = computeDockLayout(1000, 800, prefs(), ["tasks"], visible, none);
    expect(layout.panels[0].height).toBe(DOCK_PANEL_META.tasks.baselineHeightPx);
    expect(layout.panels[0].fixed).toBe(false);
  });

  it("hides a panel excluded by `visible` without shrinking the rest", () => {
    const layout = computeDockLayout(1000, 800, prefs(), ["prompt", "tasks"], (id) => id !== "tasks", none);
    expect(layout.panels.map((p) => p.id)).toEqual(["prompt"]);
    expect(layout.dividers.map((d) => d.id)).toEqual(["prompt"]);
  });
});
