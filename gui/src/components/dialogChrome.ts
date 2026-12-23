import type { CSSProperties } from "react";

/**
 * Shared dialog panel geometry.
 *
 * Every dialog is `position: fixed; inset: 0` inside App's zoom wrapper, which
 * is `transform: scale(factor)` sized `100/factor vw × 100/factor vh`. A
 * transformed ancestor is the containing block for a fixed descendant, so
 * `vh`/`vw` here measure the *unscaled* viewport and are then scaled again:
 * at 120% zoom a `90vh` panel becomes 108vh of screen and its buttons land
 * below the window. Percentages resolve against the overlay, which already
 * tracks the visible viewport at every zoom.
 *
 * So a panel is capped in `%`, never `vh`/`vw`; it is a flex column; and it
 * clips, so the body region (`dialogBody`) between a pinned header and pinned
 * actions scrolls and the buttons stay reachable. A dialog may still scroll
 * inner panes (a rail, a footer); the body is the region that takes the space
 * the header and actions leave.
 */
export function dialogPanel(maxHeight = "90%", maxWidth = "95%"): CSSProperties {
  return {
    boxSizing: "border-box",
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
    maxHeight,
    maxWidth,
  };
}

/** The scroll region between a pinned header and pinned actions. */
export function dialogBody(extra: CSSProperties = {}): CSSProperties {
  return { flex: "1 1 auto", minHeight: 0, overflowY: "auto", ...extra };
}
