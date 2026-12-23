import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useSettingsStore } from "../stores/settings";

/** Above dialogs, drop zones and tooltips: a popup menu must never sit under content. */
export const POPUP_Z_INDEX = 10000;
const EDGE_MARGIN = 4;

/** The zoomed app root when present so popups stay in the UI-scale coordinate
 *  space; outside the app (tests) the document body is fine. */
export function popupRoot(): HTMLElement {
  return document.querySelector<HTMLElement>("[data-ui-root]") ?? document.body;
}

export interface MenuPopoverProps {
  /** Element the menu is anchored to. */
  anchor: RefObject<HTMLElement>;
  /** Align the menu's right edge (`end`) or left edge (`start`) with the anchor's. */
  align?: "start" | "end";
  /** Preferred side of the anchor; flips when there is no room. */
  placement?: "top" | "bottom";
  /** Gap between the anchor and the menu, in layout px. */
  gap?: number;
  /** Match the anchor's width (the slash-command list under the input). */
  matchAnchorWidth?: boolean;
  role?: string;
  ariaLabel?: string;
  dataModeMenu?: boolean;
  dataSandboxMenu?: boolean;
  style?: CSSProperties;
  children: ReactNode;
}

/**
 * A floating menu rendered in a portal so ancestors with `overflow: hidden`
 * (docked panels, the main output area) cannot clip it. Positioned in layout px
 * relative to the zoom root (or body outside the app), with viewport clamping
 * and flipping when the preferred side has no room.
 */
export function MenuPopover({
  anchor,
  align = "end",
  placement = "top",
  gap = 4,
  matchAnchorWidth = false,
  role,
  ariaLabel,
  dataModeMenu,
  dataSandboxMenu,
  style,
  children,
}: MenuPopoverProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; width?: number } | null>(null);
  const scalePercent = useSettingsStore((s) => s.uiScalePercent);

  useLayoutEffect(() => {
    const update = () => {
      const anchorEl = anchor.current;
      const el = ref.current;
      if (!anchorEl || !el) return;
      const root = popupRoot();
      const zoomed = root.hasAttribute("data-ui-root");
      const scale = zoomed ? scalePercent / 100 : 1;
      const body = root === document.body;
      const rootRect = body ? { left: 0, top: 0 } : root.getBoundingClientRect();
      const rootW = body ? window.innerWidth / scale : root.clientWidth || window.innerWidth / scale;
      const rootH = body ? window.innerHeight / scale : root.clientHeight || window.innerHeight / scale;
      const ar = anchorEl.getBoundingClientRect();
      const mr = el.getBoundingClientRect();
      const anchorLeft = (ar.left - rootRect.left) / scale;
      const anchorRight = (ar.right - rootRect.left) / scale;
      const anchorTop = (ar.top - rootRect.top) / scale;
      const anchorBottom = (ar.bottom - rootRect.top) / scale;
      const anchorWidth = (ar.right - ar.left) / scale;
      const menuW = matchAnchorWidth ? anchorWidth : mr.width / scale;
      const menuH = mr.height / scale;

      let left = align === "end" ? anchorRight - menuW : anchorLeft;
      left = Math.max(EDGE_MARGIN, Math.min(left, Math.max(EDGE_MARGIN, rootW - menuW - EDGE_MARGIN)));

      let top = placement === "top" ? anchorTop - gap - menuH : anchorBottom + gap;
      if (placement === "top" && top < EDGE_MARGIN) {
        const below = anchorBottom + gap;
        top =
          below + menuH <= rootH - EDGE_MARGIN
            ? below
            : Math.max(EDGE_MARGIN, rootH - menuH - EDGE_MARGIN);
      } else if (placement === "bottom" && top + menuH > rootH - EDGE_MARGIN) {
        const above = anchorTop - gap - menuH;
        top = above >= EDGE_MARGIN ? above : Math.max(EDGE_MARGIN, rootH - menuH - EDGE_MARGIN);
      }

      setPos((prev) =>
        prev && prev.left === left && prev.top === top && prev.width === (matchAnchorWidth ? anchorWidth : undefined)
          ? prev
          : { left, top, width: matchAnchorWidth ? anchorWidth : undefined },
      );
    };

    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => update())
        : null;
    if (ref.current) ro?.observe(ref.current);
    if (anchor.current) ro?.observe(anchor.current);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
      ro?.disconnect();
    };
  }, [anchor, align, placement, gap, scalePercent, matchAnchorWidth]);

  return createPortal(
    <div
      ref={ref}
      role={role}
      aria-label={ariaLabel}
      data-mode-menu={dataModeMenu ? "" : undefined}
      data-sandbox-menu={dataSandboxMenu ? "" : undefined}
      style={{
        position: "fixed",
        left: pos?.left ?? 0,
        top: pos?.top ?? 0,
        width: pos?.width,
        zIndex: POPUP_Z_INDEX,
        visibility: pos ? "visible" : "hidden",
        ...style,
      }}
    >
      {children}
    </div>,
    popupRoot(),
  );
}
