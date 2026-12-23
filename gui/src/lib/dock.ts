// Dockable panels: which window edge each panel sits on, plus its size along
// the axis perpendicular to that edge. Pure data + helpers so the layout rules
// can be unit-tested without React or the store.

export type DockEdge = "left" | "top" | "right" | "bottom";
export type DockAxis = "x" | "y";
export type DockPanelId = "prompt" | "subagents" | "tasks" | "browser";

export const DOCK_EDGES: DockEdge[] = ["left", "top", "right", "bottom"];

export const DOCK_EDGE_LABELS: Record<DockEdge, string> = {
  left: "Left",
  top: "Top",
  right: "Right",
  bottom: "Bottom",
};

export interface DockPanelMeta {
  label: string;
  defaultEdge: DockEdge;
  /** Width on a left/right edge while `sizePx` is null, and the drag baseline
   *  when the panel has not been laid out yet. */
  defaultWidthPx: number;
  /** Height baseline on a top/bottom edge (drag start before a measurement). */
  baselineHeightPx: number;
  /** Cap for a content-sized panel on a top/bottom edge: absolute px and a
   *  fraction of the visible viewport (the smaller wins). null = no cap. */
  autoMaxHeightPx: number | null;
  autoMaxHeightFraction: number | null;
  minWidthPx: number;
  minHeightPx: number;
}

export const DOCK_PANEL_META: Record<DockPanelId, DockPanelMeta> = {
  prompt: {
    label: "prompt",
    defaultEdge: "bottom",
    defaultWidthPx: 380,
    baselineHeightPx: 160,
    autoMaxHeightPx: null,
    autoMaxHeightFraction: null,
    minWidthPx: 260,
    minHeightPx: 64,
  },
  subagents: {
    label: "subagents",
    defaultEdge: "bottom",
    defaultWidthPx: 380,
    baselineHeightPx: 260,
    autoMaxHeightPx: 420,
    autoMaxHeightFraction: 0.5,
    minWidthPx: 220,
    minHeightPx: 64,
  },
  tasks: {
    label: "tasks",
    defaultEdge: "bottom",
    defaultWidthPx: 380,
    baselineHeightPx: 220,
    autoMaxHeightPx: 320,
    autoMaxHeightFraction: 0.4,
    minWidthPx: 220,
    minHeightPx: 64,
  },
  browser: {
    label: "browser",
    defaultEdge: "right",
    defaultWidthPx: 520,
    baselineHeightPx: 360,
    autoMaxHeightPx: 480,
    autoMaxHeightFraction: 0.5,
    minWidthPx: 280,
    minHeightPx: 120,
  },
};

/** Stacking order within an edge, in visual order (top->bottom, left->right).
 *  The bottom edge keeps the pre-dock order — subagents above tasks above the
 *  prompt — so the default layout is unchanged. */
export const EDGE_PANEL_ORDER: Record<DockEdge, DockPanelId[]> = {
  top: ["prompt", "subagents", "tasks", "browser"],
  bottom: ["subagents", "tasks", "prompt", "browser"],
  left: ["prompt", "subagents", "tasks", "browser"],
  right: ["prompt", "subagents", "tasks", "browser"],
};

export interface DockPref {
  edge: DockEdge;
  /** Explicit cross-axis size in layout px (width on left/right, height on
   *  top/bottom). null = the panel's natural size. */
  sizePx: number | null;
}

export type DockPrefs = Record<DockPanelId, DockPref>;

export const DOCK_MAX_FRACTION = 0.8;
export const DOCK_DROP_ZONE_FRACTION = 0.2;
export const DOCK_DROP_ZONE_MIN_PX = 48;
export const DOCK_DIVIDER_PX = 10;

export function axisOfEdge(edge: DockEdge): DockAxis {
  return isSideEdge(edge) ? "x" : "y";
}

/** A left/right panel is a tall narrow strip, so its contents reorient as a
 *  column of rows rather than one wide row. */
export function isSideEdge(edge: DockEdge): boolean {
  return edge === "left" || edge === "right";
}

export function minCrossSize(id: DockPanelId, edge: DockEdge): number {
  const meta = DOCK_PANEL_META[id];
  return axisOfEdge(edge) === "x" ? meta.minWidthPx : meta.minHeightPx;
}

export function clampDockSize(sizePx: number, axisLayoutPx: number, minSizePx: number): number {
  const max = Math.max(minSizePx, Math.floor(axisLayoutPx * DOCK_MAX_FRACTION));
  return Math.min(max, Math.max(minSizePx, Math.round(sizePx)));
}

const DOCK_STORAGE_PREFIX = "shibacode.dock.";

export function dockStorageKey(id: DockPanelId): string {
  return `${DOCK_STORAGE_PREFIX}${id}`;
}

export function defaultDockPref(id: DockPanelId): DockPref {
  return { edge: DOCK_PANEL_META[id].defaultEdge, sizePx: null };
}

export function defaultDockPrefs(): DockPrefs {
  return {
    prompt: defaultDockPref("prompt"),
    subagents: defaultDockPref("subagents"),
    tasks: defaultDockPref("tasks"),
    browser: defaultDockPref("browser"),
  };
}

export function loadDockPref(id: DockPanelId): DockPref {
  const fallback = defaultDockPref(id);
  try {
    const raw = window.localStorage.getItem(dockStorageKey(id));
    if (raw === null) return fallback;
    const parsed = JSON.parse(raw) as Partial<DockPref> | null;
    if (!parsed || typeof parsed !== "object") return fallback;
    const edge =
      typeof parsed.edge === "string" && (DOCK_EDGES as string[]).includes(parsed.edge)
        ? (parsed.edge as DockEdge)
        : fallback.edge;
    const n = parsed.sizePx;
    const sizePx =
      typeof n === "number" && Number.isFinite(n) && n >= minCrossSize(id, edge)
        ? Math.round(n)
        : null;
    return { edge, sizePx };
  } catch {
    return fallback;
  }
}

export function loadDockPrefs(): DockPrefs {
  return {
    prompt: loadDockPref("prompt"),
    subagents: loadDockPref("subagents"),
    tasks: loadDockPref("tasks"),
    browser: loadDockPref("browser"),
  };
}

export function saveDockPref(id: DockPanelId, pref: DockPref): void {
  try {
    window.localStorage.setItem(dockStorageKey(id), JSON.stringify(pref));
  } catch {
    // Storage disabled: the dock still works, it just forgets.
  }
}

/** A panel's width on a left/right edge: its explicit size, else the default. */
export function panelWidth(pref: DockPref, id: DockPanelId): number {
  return pref.sizePx ?? DOCK_PANEL_META[id].defaultWidthPx;
}

/** Width of a left/right strip: panels on one edge share the strip width, so
 *  the widest of them sets it. */
export function stripWidth(prefs: DockPrefs, edge: DockEdge, ids: DockPanelId[]): number {
  let max = 0;
  for (const id of ids) {
    if (prefs[id].edge !== edge) continue;
    max = Math.max(max, panelWidth(prefs[id], id));
  }
  return max;
}

/** The narrowest a strip on `edge` may get: the largest min among its panels. */
export function stripMinWidth(ids: DockPanelId[]): number {
  let max = 0;
  for (const id of ids) max = Math.max(max, DOCK_PANEL_META[id].minWidthPx);
  return max;
}

export function clampStripSize(sizePx: number, axisLayoutPx: number, ids: DockPanelId[]): number {
  return clampDockSize(sizePx, axisLayoutPx, stripMinWidth(ids));
}

/** Panels hosted by a frame that sit on `edge`, in visual order. */
export function panelsOnEdge(
  prefs: DockPrefs,
  edge: DockEdge,
  hosted: DockPanelId[],
): DockPanelId[] {
  return EDGE_PANEL_ORDER[edge].filter((id) => hosted.includes(id) && prefs[id].edge === edge);
}

export interface DockPanelRect {
  id: DockPanelId;
  edge: DockEdge;
  left: number;
  top: number;
  width: number;
  height: number;
  /** Height fixed (explicit size, capped auto content, or a side share): the
   *  box scrolls its content. False = content-sized row that grows. */
  fixed: boolean;
}

export interface DockDividerRect {
  id: DockPanelId;
  edge: DockEdge;
  orientation: "horizontal" | "vertical";
  left: number;
  top: number;
  width: number;
  height: number;
  /** Panels a drag on this divider resizes (one height, or a shared strip). */
  ids: DockPanelId[];
}

export interface DockLayout {
  panels: DockPanelRect[];
  dividers: DockDividerRect[];
  /** Insets of the centre area inside the frame. */
  center: { left: number; top: number; right: number; bottom: number };
}

/**
 * Lay out one frame `width` x `height` (layout px) with a centre area and
 * panels docked on its edges. Top/bottom panels stack as rows, each with its
 * own horizontal divider on the centre side; left/right panels share one strip
 * width and stack at equal height with a single vertical divider facing the
 * centre.
 *
 * `visible` excludes absent panels; `measured` supplies a content-sized
 * panel's natural height (undefined/0 = use its baseline).
 */
export function computeDockLayout(
  width: number,
  height: number,
  prefs: DockPrefs,
  hosted: DockPanelId[],
  visible: (id: DockPanelId) => boolean,
  measured: (id: DockPanelId) => number | undefined,
): DockLayout {
  const on = (edge: DockEdge) => panelsOnEdge(prefs, edge, hosted).filter(visible);
  const leftIds = on("left");
  const rightIds = on("right");
  const topIds = on("top");
  const bottomIds = on("bottom");
  const D = DOCK_DIVIDER_PX;

  const leftW = leftIds.length
    ? clampStripSize(stripWidth(prefs, "left", leftIds), width, leftIds)
    : 0;
  const rightW = rightIds.length
    ? clampStripSize(stripWidth(prefs, "right", rightIds), width, rightIds)
    : 0;
  const centerLeft = leftIds.length ? leftW + D : 0;
  const centerRight = rightIds.length ? rightW + D : 0;
  const contentWidth = Math.max(0, width - centerLeft - centerRight);

  const panelHeight = (id: DockPanelId): { h: number; fixed: boolean } => {
    const sizePx = prefs[id].sizePx;
    if (sizePx !== null) return { h: sizePx, fixed: true };
    const meta = DOCK_PANEL_META[id];
    const m = measured(id);
    if (m === undefined || m <= 0) return { h: meta.baselineHeightPx, fixed: false };
    let cap = Number.POSITIVE_INFINITY;
    if (meta.autoMaxHeightPx !== null) cap = Math.min(cap, meta.autoMaxHeightPx);
    if (meta.autoMaxHeightFraction !== null) {
      cap = Math.min(cap, Math.floor(height * meta.autoMaxHeightFraction));
    }
    const rounded = Math.max(1, Math.round(m));
    return { h: Math.min(rounded, cap), fixed: rounded > cap };
  };

  const panels: DockPanelRect[] = [];
  const dividers: DockDividerRect[] = [];

  let topCursor = 0;
  for (const id of topIds) {
    const { h, fixed } = panelHeight(id);
    panels.push({ id, edge: "top", left: centerLeft, top: topCursor, width: contentWidth, height: h, fixed });
    topCursor += h;
    dividers.push({
      id,
      edge: "top",
      orientation: "horizontal",
      left: centerLeft,
      top: topCursor,
      width: contentWidth,
      height: D,
      ids: [id],
    });
    topCursor += D;
  }

  let bottomCursor = height;
  for (const id of [...bottomIds].reverse()) {
    const { h, fixed } = panelHeight(id);
    bottomCursor -= h;
    panels.push({
      id,
      edge: "bottom",
      left: centerLeft,
      top: bottomCursor,
      width: contentWidth,
      height: h,
      fixed,
    });
    bottomCursor -= D;
    dividers.push({
      id,
      edge: "bottom",
      orientation: "horizontal",
      left: centerLeft,
      top: bottomCursor,
      width: contentWidth,
      height: D,
      ids: [id],
    });
  }
  const centerBottom = height - bottomCursor;

  const placeSide = (edge: DockEdge, ids: DockPanelId[], w: number) => {
    if (ids.length === 0) return;
    const share = height / ids.length;
    ids.forEach((id, i) => {
      panels.push({
        id,
        edge,
        left: edge === "left" ? 0 : width - w,
        top: i * share,
        width: w,
        height: share,
        fixed: true,
      });
    });
    dividers.push({
      id: ids[0],
      edge,
      orientation: "vertical",
      left: edge === "left" ? w : width - w - D,
      top: 0,
      width: D,
      height,
      ids,
    });
  };
  placeSide("left", leftIds, leftW);
  placeSide("right", rightIds, rightW);

  return {
    panels,
    dividers,
    center: { left: centerLeft, top: topCursor, right: centerRight, bottom: centerBottom },
  };
}

export interface EdgeRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

function dropZone(width: number, height: number) {
  return {
    x: Math.max(DOCK_DROP_ZONE_MIN_PX, width * DOCK_DROP_ZONE_FRACTION),
    y: Math.max(DOCK_DROP_ZONE_MIN_PX, height * DOCK_DROP_ZONE_FRACTION),
  };
}

/** The window edge a panel dropped at (x, y in screen px) lands on, or null
 *  when the pointer is in the middle of the window. The nearest of the edges
 *  within the drop zone wins, so a corner goes to the closer edge. */
export function edgeAtPoint(
  x: number,
  y: number,
  width: number,
  height: number,
): DockEdge | null {
  if (width <= 0 || height <= 0) return null;
  const zone = dropZone(width, height);
  const candidates: { edge: DockEdge; dist: number }[] = [];
  if (x <= zone.x) candidates.push({ edge: "left", dist: x });
  if (x >= width - zone.x) candidates.push({ edge: "right", dist: width - x });
  if (y <= zone.y) candidates.push({ edge: "top", dist: y });
  if (y >= height - zone.y) candidates.push({ edge: "bottom", dist: height - y });
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.dist - b.dist);
  return candidates[0].edge;
}

/** The translucent drop zone rectangle (layout px) for one edge. */
export function edgeDropRect(edge: DockEdge, width: number, height: number): EdgeRect {
  const zone = dropZone(width, height);
  switch (edge) {
    case "left":
      return { left: 0, top: 0, width: zone.x, height };
    case "right":
      return { left: width - zone.x, top: 0, width: zone.x, height };
    case "top":
      return { left: 0, top: 0, width, height: zone.y };
    case "bottom":
      return { left: 0, top: height - zone.y, width, height: zone.y };
  }
}
