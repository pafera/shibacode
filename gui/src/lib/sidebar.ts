// Pure sidebar resize/autohide helpers (mirrors shibaterm), side-effect free
// for unit testing and reuse by App.tsx.

export const SIDEBAR_MAX = 400;
export const SIDEBAR_SNAP = 40; // below this, a drag snaps shut (0)
export const SIDEBAR_DEFAULT = 220;

// Clamp a raw drag X to [0, SIDEBAR_MAX], snapping to 0 below SIDEBAR_SNAP.
export function clampSidebarWidth(rawPx: number): number {
  const bounded = Math.max(0, Math.min(SIDEBAR_MAX, rawPx));
  return bounded < SIDEBAR_SNAP ? 0 : bounded;
}

export function pxToPercent(px: number, winW: number): number {
  return Math.max(0, Math.min(100, Math.round((px / Math.max(1, winW)) * 100)));
}

export function percentToPx(percent: number, winW: number): number {
  return Math.max(0, Math.min(SIDEBAR_MAX, Math.round((percent / 100) * winW)));
}

// Peek width for a collapsed sidebar: last open width, floored at 20% of window.
export function computePeekWidth(lastOpenWidth: number, winW: number): number {
  return Math.max(lastOpenWidth, Math.floor(winW * 0.2));
}
