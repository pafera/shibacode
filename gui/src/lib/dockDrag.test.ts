import { beforeEach, describe, expect, it } from "vitest";
import { consumeDockDragClick, startDockDrag } from "./dockDrag";
import { useDockStore } from "../stores/dock";
import { defaultDockPrefs } from "./dock";

beforeEach(() => {
  localStorage.clear();
  useDockStore.setState({ panels: defaultDockPrefs(), drag: null });
  // Drain the click-suppression flag a previous test may have left set.
  consumeDockDragClick();
});

function drag(downX: number, downY: number, moveX: number, moveY: number) {
  startDockDrag("tasks", { clientX: downX, clientY: downY });
  window.dispatchEvent(new MouseEvent("mousemove", { clientX: moveX, clientY: moveY }));
  window.dispatchEvent(new MouseEvent("mouseup"));
}

describe("startDockDrag", () => {
  it("moves the panel to the edge the pointer is released on", () => {
    drag(500, 400, 5, 300);
    expect(useDockStore.getState().panels.tasks.edge).toBe("left");
    expect(useDockStore.getState().drag).toBeNull();
  });

  it("leaves the panel alone when released in the middle of the window", () => {
    drag(500, 400, 500, 400);
    expect(useDockStore.getState().panels.tasks.edge).toBe("bottom");
  });

  it("treats a small movement as a click, not a drag", () => {
    drag(500, 400, 502, 401);
    expect(useDockStore.getState().panels.tasks.edge).toBe("bottom");
    // ...and does not swallow the click's collapse toggle.
    expect(consumeDockDragClick()).toBe(false);
  });

  it("suppresses the header click after a real drag so the panel does not collapse", () => {
    drag(500, 400, 5, 300);
    expect(consumeDockDragClick()).toBe(true);
    expect(consumeDockDragClick()).toBe(false);
  });

  it("removes the drag shield and restores the cursor on release", () => {
    startDockDrag("tasks", { clientX: 500, clientY: 400 });
    window.dispatchEvent(new MouseEvent("mousemove", { clientX: 5, clientY: 300 }));
    expect(document.querySelector("[data-dock-shield]")).not.toBeNull();
    window.dispatchEvent(new MouseEvent("mouseup"));
    expect(document.querySelector("[data-dock-shield]")).toBeNull();
    expect(document.documentElement.style.cursor).toBe("");
    expect(document.documentElement.style.userSelect).toBe("");
  });
});
