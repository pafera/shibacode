import { create } from "zustand";
import {
  axisOfEdge,
  clampDockSize,
  clampStripSize,
  defaultDockPref,
  edgeAtPoint,
  loadDockPrefs,
  minCrossSize,
  saveDockPref,
  type DockEdge,
  type DockPanelId,
  type DockPref,
  type DockPrefs,
} from "../lib/dock";
import { useSettingsStore } from "./settings";

/** A dock drag in flight: the panel being moved and the edge under the
 *  pointer (null = the middle of the window, which drops nothing). */
export interface DockDrag {
  id: DockPanelId;
  target: DockEdge | null;
}

export interface DockState {
  panels: DockPrefs;
  drag: DockDrag | null;
  /** Move a panel to `edge`. A size only means something along its edge's
   *  axis, so a move across axes drops the explicit size. */
  setEdge(id: DockPanelId, edge: DockEdge): void;
  /** Resize one panel's cross axis (width on left/right, height on top/bottom). */
  setSize(id: DockPanelId, sizePx: number | null): void;
  /** Resize panels sharing an edge (a left/right strip has one width; each
   *  top/bottom row owns its own height, so `ids` is one panel there). */
  setEdgeSize(ids: DockPanelId[], sizePx: number | null): void;
  /** Back to the panel's default edge and natural size. */
  reset(id: DockPanelId): void;
  beginDrag(id: DockPanelId): void;
  dragTo(x: number, y: number): void;
  /** End the drag; `drop` moves the panel onto the edge under the pointer. */
  endDrag(drop: boolean): void;
}

function layoutAxisPx(axis: "x" | "y"): number {
  const scale = useSettingsStore.getState().uiScalePercent / 100;
  return axis === "x" ? window.innerWidth / scale : window.innerHeight / scale;
}

/** Persisted per panel in localStorage (`shibacode.dock.<id>`): window layout
 *  preferences, the same class as the sidebar width, so a drag never pays a
 *  backend round trip. */
export const useDockStore = create<DockState>((set, get) => ({
  panels: loadDockPrefs(),
  drag: null,

  setEdge: (id, edge) =>
    set((s) => {
      const prev = s.panels[id];
      const kept = axisOfEdge(prev.edge) === axisOfEdge(edge) ? prev.sizePx : null;
      const sizePx =
        kept === null
          ? null
          : clampDockSize(kept, layoutAxisPx(axisOfEdge(edge)), minCrossSize(id, edge));
      const pref: DockPref = { edge, sizePx };
      saveDockPref(id, pref);
      return { panels: { ...s.panels, [id]: pref } };
    }),

  setSize: (id, sizePx) =>
    set((s) => {
      const edge = s.panels[id].edge;
      const clamped =
        sizePx === null
          ? null
          : clampDockSize(sizePx, layoutAxisPx(axisOfEdge(edge)), minCrossSize(id, edge));
      const pref: DockPref = { ...s.panels[id], sizePx: clamped };
      saveDockPref(id, pref);
      return { panels: { ...s.panels, [id]: pref } };
    }),

  setEdgeSize: (ids, sizePx) =>
    set((s) => {
      if (ids.length === 0) return {};
      const edge = s.panels[ids[0]].edge;
      const clamped =
        sizePx === null
          ? null
          : axisOfEdge(edge) === "x"
            ? clampStripSize(sizePx, layoutAxisPx("x"), ids)
            : clampDockSize(sizePx, layoutAxisPx("y"), minCrossSize(ids[0], edge));
      const next: DockPrefs = { ...s.panels };
      for (const id of ids) {
        next[id] = { ...next[id], sizePx: clamped };
        saveDockPref(id, next[id]);
      }
      return { panels: next };
    }),

  reset: (id) =>
    set((s) => {
      const pref = defaultDockPref(id);
      saveDockPref(id, pref);
      return { panels: { ...s.panels, [id]: pref } };
    }),

  beginDrag: (id) => set({ drag: { id, target: null } }),

  dragTo: (x, y) => {
    const drag = get().drag;
    if (!drag) return;
    const target = edgeAtPoint(x, y, window.innerWidth, window.innerHeight);
    if (target === drag.target) return;
    set({ drag: { ...drag, target } });
  },

  endDrag: (drop) => {
    const drag = get().drag;
    if (!drag) return;
    if (drop && drag.target) get().setEdge(drag.id, drag.target);
    set({ drag: null });
  },
}));
