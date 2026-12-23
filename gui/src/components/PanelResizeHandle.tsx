import { useState } from "react";

export type ResizeOrientation = "horizontal" | "vertical";

interface PanelResizeHandleProps {
  label: string;
  /** "horizontal" is a bar dragged up/down (top/bottom edges); "vertical" is
   *  a bar dragged left/right (left/right edges). */
  orientation?: ResizeOrientation;
  valueNow: number;
  valueMin: number;
  valueMax: number;
  onMouseDown: React.MouseEventHandler<HTMLDivElement>;
  onKeyDown: React.KeyboardEventHandler<HTMLDivElement>;
  onDoubleClick: () => void;
}

/** Draggable divider on the edge of a docked panel: drag to resize, arrow /
 *  Page keys when focused, double-click to restore the default size. */
export function PanelResizeHandle({
  label,
  orientation = "horizontal",
  valueNow,
  valueMin,
  valueMax,
  onMouseDown,
  onKeyDown,
  onDoubleClick,
}: PanelResizeHandleProps) {
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const active = hover || focus;
  const vertical = orientation === "vertical";

  return (
    <div
      role="separator"
      aria-orientation={orientation}
      aria-label={label}
      aria-valuemin={valueMin}
      aria-valuemax={valueMax}
      aria-valuenow={valueNow}
      tabIndex={0}
      title="Drag to resize · double-click to reset"
      onMouseDown={onMouseDown}
      onKeyDown={onKeyDown}
      onDoubleClick={onDoubleClick}
      onClick={(e) => e.stopPropagation()}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={() => setFocus(true)}
      onBlur={() => setFocus(false)}
      style={{
        ...(vertical ? { width: 10 } : { height: 10 }),
        flexShrink: 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        cursor: vertical ? "col-resize" : "row-resize",
        touchAction: "none",
        outline: focus ? "1px solid var(--ui-accent-primary)" : undefined,
        outlineOffset: -1,
      }}
    >
      <span
        aria-hidden="true"
        style={{
          ...(vertical ? { width: 3, height: 36 } : { width: 36, height: 3 }),
          borderRadius: 2,
          background: active ? "var(--ui-accent-primary)" : "var(--ui-text-dim)",
          opacity: active ? 1 : 0.6,
        }}
      />
    </div>
  );
}
