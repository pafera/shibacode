import { armDragShield } from "./dragShield";
import { useDockStore } from "../stores/dock";
import type { DockPanelId } from "./dock";

const DRAG_THRESHOLD_PX = 6;

// Set when a drag ends so the click that follows a dragged header does not
// also toggle the panel's collapse state.
let suppressClick = false;

/** True once after a completed drag; the header click handler consumes it. */
export function consumeDockDragClick(): boolean {
  if (!suppressClick) return false;
  suppressClick = false;
  return true;
}

/**
 * Start a dock drag from a panel header. The panel only starts moving once
 * the pointer travels past a small threshold, so an ordinary click (toggle
 * collapse) still works. Coordinates are screen px; `edgeAtPoint` compares
 * them with the window's screen size.
 */
export function startDockDrag(id: DockPanelId, down: { clientX: number; clientY: number }): void {
  const startX = down.clientX;
  const startY = down.clientY;
  let started = false;
  let release: (() => void) | null = null;

  const onMove = (e: MouseEvent) => {
    if (!started) {
      if (Math.abs(e.clientX - startX) + Math.abs(e.clientY - startY) < DRAG_THRESHOLD_PX) {
        return;
      }
      started = true;
      release = armDragShield("grabbing");
      useDockStore.getState().beginDrag(id);
    }
    useDockStore.getState().dragTo(e.clientX, e.clientY);
  };
  const onUp = () => {
    window.removeEventListener("mousemove", onMove);
    window.removeEventListener("mouseup", onUp);
    if (started) {
      useDockStore.getState().endDrag(true);
      release?.();
      suppressClick = true;
    }
  };
  window.addEventListener("mousemove", onMove);
  window.addEventListener("mouseup", onUp);
}
