import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

// Tooltip popover on hover after a delay; portal-rendered to avoid parent overflow clipping.
interface TooltipProps {
  /** The content to show inside the popover. When falsy, no tooltip renders. */
  content: React.ReactNode;
  /** The trigger element the tooltip attaches to. */
  children: React.ReactNode;
  /** Hover delay before showing (ms). Default 0 — appears immediately. */
  delayMs?: number;
  /** Class for the wrapper span, e.g. to preserve flex layout of the trigger. */
  className?: string;
  /** Styles for the wrapper span, e.g. flex properties the trigger itself carried. */
  style?: React.CSSProperties;
  /** Which side of the trigger the popover appears on. Default "top". */
  placement?: "top" | "bottom";
}

export function Tooltip({ content, children, delayMs = 0, className, style, placement = "top" }: TooltipProps) {
  const [visible, setVisible] = useState(false);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLSpanElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => clearTimer();
  }, [clearTimer]);

  const computePosition = useCallback(() => {
    if (!triggerRef.current) return null;
    const rect = triggerRef.current.getBoundingClientRect();
    return placement === "top"
      ? {
          top: rect.top - 6,          // 6px gap above the trigger
          left: rect.left + rect.width / 2, // centre on the trigger's horizontal midpoint
        }
      : { top: rect.bottom + 6, left: rect.left + rect.width / 2 };
  }, [placement]);

  // Track scroll/resize while the tooltip is visible so it follows the trigger.
  useEffect(() => {
    if (!visible) return;
    const reposition = () => {
      const p = computePosition();
      if (p) setPosition(p);
    };
    reposition();
    window.addEventListener("scroll", reposition, true);
    window.addEventListener("resize", reposition);
    return () => {
      window.removeEventListener("scroll", reposition, true);
      window.removeEventListener("resize", reposition);
    };
  }, [visible, computePosition]);

  // A "top" tooltip near the window's top edge is slid down until it fits
  // rather than flipped below the trigger, where the cursor would cover it.
  // Runs before paint, so the correction is never visible.
  useLayoutEffect(() => {
    if (!visible || !position || placement !== "top" || !popoverRef.current) return;
    const minTop = popoverRef.current.getBoundingClientRect().height + 4;
    if (position.top < minTop) setPosition({ ...position, top: minTop });
  }, [visible, position, placement]);

  const handlePointerEnter = () => {
    clearTimer();
    timerRef.current = setTimeout(() => {
      const p = computePosition();
      if (p) setPosition(p);
      setVisible(true);
    }, delayMs);
  };

  const handlePointerLeave = () => {
    clearTimer();
    setVisible(false);
    setPosition(null);
  };

  if (!content) {
    return <>{children}</>;
  }

  return (
    <>
      <span
        ref={triggerRef}
        onPointerEnter={handlePointerEnter}
        onPointerLeave={handlePointerLeave}
        className={className}
        style={{ display: "inline-flex", ...style }}
      >
        {children}
      </span>
      {visible && position &&
        createPortal(
          <div
            ref={popoverRef}
            role="tooltip"
            onClick={(e) => e.stopPropagation()}
            style={{
              position: "fixed",
              top: position.top,
              left: position.left,
              transform: placement === "top" ? "translateX(-50%) translateY(-100%)" : "translateX(-50%)",
              background: "var(--ui-hover-bg)",
              color: "var(--ui-hover-text)",
              borderRadius: 6,
              padding: "6px 10px",
              fontSize: 12,
              lineHeight: 1.4,
              whiteSpace: "pre-line",
              maxWidth: 360,
              boxShadow: "0 2px 8px rgba(0,0,0,0.3)",
              zIndex: 9999,
              // Never take the pointer: a popover that lands under the cursor
              // would fire pointerleave on the trigger, hiding itself, and the
              // cursor would re-enter the trigger — a show/hide flicker loop.
              pointerEvents: "none",
            }}
          >
            {content}
          </div>,
          document.body,
        )
      }
    </>
  );
}
