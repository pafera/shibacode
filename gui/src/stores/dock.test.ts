import { beforeEach, describe, expect, it } from "vitest";
import { useDockStore } from "./dock";
import { defaultDockPrefs } from "../lib/dock";

beforeEach(() => {
  localStorage.clear();
  useDockStore.setState({ panels: defaultDockPrefs(), drag: null });
});

describe("edges", () => {
  it("moves a panel to another edge and persists it", () => {
    useDockStore.getState().setEdge("prompt", "left");
    expect(useDockStore.getState().panels.prompt.edge).toBe("left");
    expect(JSON.parse(localStorage.getItem("shibacode.dock.prompt")!)).toEqual({
      edge: "left",
      sizePx: null,
    });
  });

  it("drops the explicit size when the move crosses axes, keeps it within one", () => {
    useDockStore.getState().setSize("prompt", 200);
    useDockStore.getState().setEdge("prompt", "top");
    expect(useDockStore.getState().panels.prompt).toEqual({ edge: "top", sizePx: 200 });

    useDockStore.getState().setEdge("prompt", "right");
    expect(useDockStore.getState().panels.prompt).toEqual({ edge: "right", sizePx: null });
  });

  it("re-clamps a kept size against the new edge's minimum", () => {
    // A same-axis move keeps the explicit size, and the store re-applies the
    // edge's minimum so a value can never sit under it.
    useDockStore.getState().setSize("prompt", 200);
    useDockStore.getState().setEdge("prompt", "top");
    expect(useDockStore.getState().panels.prompt).toEqual({ edge: "top", sizePx: 200 });
    useDockStore.getState().setEdge("prompt", "left");
    expect(useDockStore.getState().panels.prompt).toEqual({ edge: "left", sizePx: null });
  });
});

describe("sizing", () => {
  it("clamps a panel's size to its min and to 80% of the layout axis", () => {
    useDockStore.getState().setSize("tasks", 10);
    expect(useDockStore.getState().panels.tasks.sizePx).toBe(64);
    useDockStore.getState().setSize("tasks", 100_000);
    expect(useDockStore.getState().panels.tasks.sizePx).toBe(Math.floor(window.innerHeight * 0.8));
  });

  it("resizes every panel sharing a side strip to one width", () => {
    useDockStore.getState().setEdge("tasks", "right");
    useDockStore.getState().setEdge("subagents", "right");
    useDockStore.getState().setEdgeSize(["browser", "tasks", "subagents"], 300);
    const s = useDockStore.getState().panels;
    expect(s.browser.sizePx).toBe(300);
    expect(s.tasks.sizePx).toBe(300);
    expect(s.subagents.sizePx).toBe(300);
    expect(s.prompt.sizePx).toBeNull();
  });

  it("double-click reset returns the panel to its default edge and natural size", () => {
    useDockStore.getState().setEdge("browser", "left");
    useDockStore.getState().setSize("browser", 300);
    useDockStore.getState().reset("browser");
    expect(useDockStore.getState().panels.browser).toEqual({ edge: "right", sizePx: null });
  });
});

describe("drag", () => {
  it("tracks the edge under the pointer and moves the panel on drop", () => {
    useDockStore.getState().beginDrag("tasks");
    expect(useDockStore.getState().drag).toEqual({ id: "tasks", target: null });

    useDockStore.getState().dragTo(4, 300);
    expect(useDockStore.getState().drag?.target).toBe("left");

    useDockStore.getState().endDrag(true);
    expect(useDockStore.getState().panels.tasks.edge).toBe("left");
    expect(useDockStore.getState().drag).toBeNull();
  });

  it("leaves the panel where it was when the pointer is in the middle or the drag is cancelled", () => {
    useDockStore.getState().beginDrag("tasks");
    useDockStore.getState().dragTo(window.innerWidth / 2, window.innerHeight / 2);
    expect(useDockStore.getState().drag?.target).toBeNull();
    useDockStore.getState().endDrag(true);
    expect(useDockStore.getState().panels.tasks.edge).toBe("bottom");

    useDockStore.getState().beginDrag("tasks");
    useDockStore.getState().dragTo(2, 300);
    useDockStore.getState().endDrag(false);
    expect(useDockStore.getState().panels.tasks.edge).toBe("bottom");
    expect(useDockStore.getState().drag).toBeNull();
  });
});
