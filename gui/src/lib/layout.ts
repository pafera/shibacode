// Split-pane layout for the GUI content area: a binary tree of panes, each
// holding an ordered list of tab ids. Pure data + helpers (no React, no store,
// no Tauri) so the tree can be unit-tested on its own.
//
// A pane is never empty while a split exists: the store drops a pane (and
// collapses its parent split into the sibling) once its last tab leaves, which
// is also what "un-splits" the area. The tree therefore always has >= 1 pane.

export type SplitDir = "row" | "column";

export interface PaneNode {
  kind: "pane";
  id: string;
  tabIds: string[];
  activeTabId: string | null;
}

export interface SplitNode {
  kind: "split";
  id: string;
  /** "row" = side by side (vertical divider), "column" = stacked. */
  dir: SplitDir;
  /** Share of the axis given to `first`; see `clampRatio`. */
  ratio: number;
  first: LayoutNode;
  second: LayoutNode;
}

export type LayoutNode = PaneNode | SplitNode;

/** A box as fractions (0..1) of the content area — no measuring required,
 *  because every split is a ratio. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Where a split's divider sits: the leading edge, in the same fractions. */
export interface DividerRect {
  splitId: string;
  dir: SplitDir;
  x: number;
  y: number;
  /** The split's own box: a drag needs its origin and extent, not just the edge. */
  rect: Rect;
}

export interface LayoutRects {
  panes: Map<string, Rect>;
  dividers: DividerRect[];
}

export const ROOT_RECT: Rect = { x: 0, y: 0, w: 1, h: 1 };
export const MIN_RATIO = 0.15;
export const MAX_RATIO = 0.85;

export function clampRatio(ratio: number): number {
  if (!Number.isFinite(ratio)) return 0.5;
  return Math.min(MAX_RATIO, Math.max(MIN_RATIO, ratio));
}

export function makePane(
  id: string,
  tabIds: string[] = [],
  activeTabId: string | null = null,
): PaneNode {
  return { kind: "pane", id, tabIds, activeTabId };
}

/** Pane ids left-to-right / top-to-bottom. */
export function paneIds(node: LayoutNode): string[] {
  if (node.kind === "pane") return [node.id];
  return [...paneIds(node.first), ...paneIds(node.second)];
}

export function firstPaneId(node: LayoutNode): string {
  return node.kind === "pane" ? node.id : firstPaneId(node.first);
}

export function findPane(node: LayoutNode, paneId: string): PaneNode | null {
  if (node.kind === "pane") return node.id === paneId ? node : null;
  return findPane(node.first, paneId) ?? findPane(node.second, paneId);
}

/** The pane holding `tabId`, or null when the tab is in no pane. */
export function paneOfTab(node: LayoutNode, tabId: string): PaneNode | null {
  if (node.kind === "pane") return node.tabIds.includes(tabId) ? node : null;
  return paneOfTab(node.first, tabId) ?? paneOfTab(node.second, tabId);
}

export function allTabIds(node: LayoutNode): string[] {
  if (node.kind === "pane") return [...node.tabIds];
  return [...allTabIds(node.first), ...allTabIds(node.second)];
}

/** Rebuild the tree with `fn` applied to every pane. */
export function mapPanes(node: LayoutNode, fn: (pane: PaneNode) => PaneNode): LayoutNode {
  if (node.kind === "pane") return fn(node);
  return { ...node, first: mapPanes(node.first, fn), second: mapPanes(node.second, fn) };
}

/** Rebuild the tree with the pane `paneId` replaced by whatever `make` returns
 *  (a plain pane edit, or a split wrapping it). */
export function replacePane(
  node: LayoutNode,
  paneId: string,
  make: (pane: PaneNode) => LayoutNode,
): LayoutNode {
  if (node.kind === "pane") return node.id === paneId ? make(node) : node;
  return {
    ...node,
    first: replacePane(node.first, paneId, make),
    second: replacePane(node.second, paneId, make),
  };
}

/** Drop a pane; its parent split collapses into the surviving sibling. Null
 *  only when the tree was that single pane. */
export function removePane(node: LayoutNode, paneId: string): LayoutNode | null {
  if (node.kind === "pane") return node.id === paneId ? null : node;
  const first = removePane(node.first, paneId);
  const second = removePane(node.second, paneId);
  if (first === null) return second;
  if (second === null) return first;
  return { ...node, first, second };
}

/** The pane that survives when `paneId` is removed, so focus can land on it. */
export function siblingPaneId(node: LayoutNode, paneId: string): string | null {
  if (node.kind === "pane") return null;
  if (node.first.kind === "pane" && node.first.id === paneId) return firstPaneId(node.second);
  if (node.second.kind === "pane" && node.second.id === paneId) return firstPaneId(node.first);
  return siblingPaneId(node.first, paneId) ?? siblingPaneId(node.second, paneId);
}

/** Walk the tree accumulating each pane's box, plus each divider's edge. */
export function collectRects(
  node: LayoutNode,
  rect: Rect = ROOT_RECT,
  out: LayoutRects = { panes: new Map(), dividers: [] },
): LayoutRects {
  if (node.kind === "pane") {
    out.panes.set(node.id, rect);
    return out;
  }
  const { x, y, w, h } = rect;
  if (node.dir === "row") {
    const firstW = w * node.ratio;
    out.dividers.push({ splitId: node.id, dir: "row", x: x + firstW, y, rect });
    collectRects(node.first, { x, y, w: firstW, h }, out);
    collectRects(node.second, { x: x + firstW, y, w: w - firstW, h }, out);
  } else {
    const firstH = h * node.ratio;
    out.dividers.push({ splitId: node.id, dir: "column", x, y: y + firstH, rect });
    collectRects(node.first, { x, y, w, h: firstH }, out);
    collectRects(node.second, { x, y: y + firstH, w, h: h - firstH }, out);
  }
  return out;
}
