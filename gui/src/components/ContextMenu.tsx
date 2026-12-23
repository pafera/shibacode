import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { POPUP_Z_INDEX, popupRoot } from "./MenuPopover";

export interface MenuItem {
  label: string;
  onSelect: () => void;
  disabled?: boolean;
  /** Dimmed trailing note, e.g. what the action will spawn. */
  hint?: string;
}

interface ContextMenuProps {
  /** Cursor position in screen px (React's clientX/clientY). */
  x: number;
  y: number;
  /** UI zoom factor. The menu is drawn inside the scaled wrapper, so its
   *  layout coordinates are screen px / scale. */
  scale: number;
  items: MenuItem[];
  onClose: () => void;
}

/**
 * Cursor-anchored menu. Mount one per open (key it on the anchor) so the
 * measure-and-nudge effect below runs once and cannot compound.
 */
export function ContextMenu({ x, y, scale, items, onClose }: ContextMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [shift, setShift] = useState({ dx: 0, dy: 0 });

  // Keep the menu inside the window. getBoundingClientRect is in screen px
  // while `left`/`top` are layout px, so the correction is divided by scale.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const dx = Math.min(0, window.innerWidth - r.right - 4) / scale;
    const dy = Math.min(0, window.innerHeight - r.bottom - 4) / scale;
    if (dx !== 0 || dy !== 0) setShift({ dx, dy });
  }, [scale]);

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("blur", onClose);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("blur", onClose);
    };
  }, [onClose]);

  return createPortal(
    <div
      ref={ref}
      role="menu"
      style={{
        position: "fixed",
        left: x / scale + shift.dx,
        top: y / scale + shift.dy,
        zIndex: POPUP_Z_INDEX,
        minWidth: 168,
        padding: "4px 0",
        borderRadius: 6,
        background: "var(--chrome-bg-surface)",
        border: "1px solid var(--ui-control-border, var(--ui-control-surface))",
        boxShadow: "0 8px 24px rgba(0, 0, 0, 0.4)",
      }}
    >
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          role="menuitem"
          disabled={item.disabled}
          onClick={() => {
            item.onSelect();
            onClose();
          }}
          style={{
            display: "flex",
            alignItems: "baseline",
            justifyContent: "space-between",
            gap: 16,
            width: "100%",
            padding: "5px 12px",
            background: "none",
            border: "none",
            textAlign: "left",
            fontSize: 12,
            fontFamily: "inherit",
            color: item.disabled ? "var(--ui-text-dim)" : "var(--ui-text-primary)",
            cursor: item.disabled ? "default" : "pointer",
          }}
          onMouseEnter={(e) => {
            if (!item.disabled) e.currentTarget.style.background = "var(--ui-hover-bg)";
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = "none";
          }}
        >
          <span>{item.label}</span>
          {item.hint && (
            <span style={{ fontSize: 10, color: "var(--ui-text-muted)" }}>{item.hint}</span>
          )}
        </button>
      ))}
    </div>,
    popupRoot(),
  );
}
