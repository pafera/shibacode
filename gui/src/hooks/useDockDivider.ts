import { useCallback, useRef } from "react";
import {
  axisOfEdge,
  clampDockSize,
  clampStripSize,
  DOCK_MAX_FRACTION,
  DOCK_PANEL_META,
  minCrossSize,
  stripWidth,
  type DockEdge,
  type DockPanelId,
  type DockPrefs,
} from "../lib/dock";
import { useDockStore } from "../stores/dock";
import { useSettingsStore } from "../stores/settings";
import { armDragShield } from "../lib/dragShield";

const KEY_STEP_PX = 16;
const PAGE_STEP_PX = 80;

export interface DockDividerProps {
  label: string;
  orientation: "horizontal" | "vertical";
  valueNow: number;
  valueMin: number;
  valueMax: number;
  onMouseDown: React.MouseEventHandler<HTMLDivElement>;
  onKeyDown: React.KeyboardEventHandler<HTMLDivElement>;
  onDoubleClick: () => void;
}

export interface DockDividerOptions {
  /** The panel this divider belongs to. A top/bottom divider resizes just
   *  this panel; a left/right divider resizes the whole shared strip. */
  id: DockPanelId;
  edge: DockEdge;
  /** Panels sharing `edge` in this frame (a side strip shares one width). */
  ids: DockPanelId[];
  /** The panel's laid-out cross size, used as the drag baseline while no
   *  explicit size is stored. */
  measure: () => number;
}

function layoutScale(): number {
  return useSettingsStore.getState().uiScalePercent / 100;
}

function layoutAxisPx(edge: DockEdge): number {
  const scale = layoutScale();
  return axisOfEdge(edge) === "x" ? window.innerWidth / scale : window.innerHeight / scale;
}

function bounds(id: DockPanelId, edge: DockEdge, ids: DockPanelId[]): { min: number; max: number } {
  const min =
    axisOfEdge(edge) === "x"
      ? Math.max(...ids.map((other) => minCrossSize(other, edge)))
      : minCrossSize(id, edge);
  return { min, max: Math.max(min, Math.floor(layoutAxisPx(edge) * DOCK_MAX_FRACTION)) };
}

function currentSize(
  prefs: DockPrefs,
  id: DockPanelId,
  edge: DockEdge,
  ids: DockPanelId[],
  measure: () => number,
): number {
  if (axisOfEdge(edge) === "x") return stripWidth(prefs, edge, ids);
  const stored = prefs[id].sizePx;
  if (stored !== null) return stored;
  const measured = measure();
  return measured > 0 ? measured : DOCK_PANEL_META[id].baselineHeightPx;
}

function applySize(id: DockPanelId, edge: DockEdge, ids: DockPanelId[], sizePx: number | null) {
  const store = useDockStore.getState();
  const layoutPx = layoutAxisPx(edge);
  if (axisOfEdge(edge) === "x") {
    store.setEdgeSize(ids, sizePx === null ? null : clampStripSize(sizePx, layoutPx, ids));
  } else {
    store.setSize(id, sizePx === null ? null : clampDockSize(sizePx, layoutPx, minCrossSize(id, edge)));
  }
}

/**
 * Resize handle for one docked panel's inner edge. Dragging toward the window
 * centre grows the panel; the stored size is layout px, so pointer deltas are
 * divided by the UI zoom factor, as the sidebar drag does.
 */
export function useDockDivider({ id, edge, ids, measure }: DockDividerOptions): DockDividerProps {
  const vertical = axisOfEdge(edge) === "x";
  const dragging = useRef(false);
  // The layout calls `measure` every render; a ref keeps the handlers stable.
  const measureRef = useRef(measure);
  measureRef.current = measure;
  const idsRef = useRef(ids);
  idsRef.current = ids;

  const size = () =>
    currentSize(useDockStore.getState().panels, id, edge, idsRef.current, () => measureRef.current());

  const onMouseDown: React.MouseEventHandler<HTMLDivElement> = useCallback(
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (dragging.current) return;
      dragging.current = true;
      const startX = e.clientX;
      const startY = e.clientY;
      const startSize = size();
      const release = armDragShield(vertical ? "col-resize" : "row-resize");
      const onMove = (m: MouseEvent) => {
        const scale = layoutScale();
        const delta = vertical ? (m.clientX - startX) / scale : (m.clientY - startY) / scale;
        // Growing moves the inner edge toward the window centre: right/down
        // for a left/top panel, left/up for a right/bottom one.
        const grow = edge === "left" || edge === "top" ? delta : -delta;
        applySize(id, edge, idsRef.current, startSize + grow);
      };
      const onUp = () => {
        dragging.current = false;
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
        release();
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    },
    [edge, id, vertical],
  );

  const onKeyDown: React.KeyboardEventHandler<HTMLDivElement> = useCallback(
    (e) => {
      const growKey =
        edge === "bottom"
          ? "ArrowUp"
          : edge === "top"
            ? "ArrowDown"
            : edge === "left"
              ? "ArrowRight"
              : "ArrowLeft";
      const shrinkKey =
        growKey === "ArrowUp"
          ? "ArrowDown"
          : growKey === "ArrowDown"
            ? "ArrowUp"
            : growKey === "ArrowRight"
              ? "ArrowLeft"
              : "ArrowRight";
      const key = e.key === "PageUp" ? "ArrowUp" : e.key === "PageDown" ? "ArrowDown" : e.key;
      const step = e.key === "PageUp" || e.key === "PageDown" ? PAGE_STEP_PX : KEY_STEP_PX;
      let grow: number;
      if (key === growKey) grow = step;
      else if (key === shrinkKey) grow = -step;
      else return;
      e.preventDefault();
      e.stopPropagation();
      applySize(id, edge, idsRef.current, size() + grow);
    },
    [edge, id],
  );

  const onDoubleClick = useCallback(() => {
    applySize(id, edge, idsRef.current, null);
  }, [edge, id]);

  const { min, max } = bounds(id, edge, ids);
  return {
    label: `Resize ${DOCK_PANEL_META[id].label} panel`,
    orientation: vertical ? "vertical" : "horizontal",
    valueNow: Math.round(size()),
    valueMin: min,
    valueMax: max,
    onMouseDown,
    onKeyDown,
    onDoubleClick,
  };
}
