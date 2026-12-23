import { useState } from "react";
import { useDockStore } from "../stores/dock";
import { useSettingsStore } from "../stores/settings";
import {
  DOCK_EDGES,
  DOCK_EDGE_LABELS,
  DOCK_PANEL_META,
  edgeDropRect,
  type DockPanelId,
} from "../lib/dock";
import { startDockDrag } from "../lib/dockDrag";
import { ContextMenu, type MenuItem } from "./ContextMenu";

/** Begins a dock drag from a header's mousedown; the drag starts only after
 *  the pointer moves past a threshold, so a plain click stays a click. */
export function beginDockDrag(
  id: DockPanelId,
  e: { button: number; clientX: number; clientY: number },
) {
  if (e.button !== 0) return;
  startDockDrag(id, { clientX: e.clientX, clientY: e.clientY });
}

/** The icon in a panel's header that opens the edge picker: one row per window
 *  edge, the current edge marked. Stops propagation so it never toggles the
 *  panel's collapse state or starts a drag. */
export function DockMenuButton({ id }: { id: DockPanelId }) {
  const edge = useDockStore((s) => s.panels[id].edge);
  const scale = useSettingsStore((s) => s.uiScalePercent) / 100;
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const label = DOCK_PANEL_META[id].label;

  const items: MenuItem[] = DOCK_EDGES.map((candidate) => ({
    label: DOCK_EDGE_LABELS[candidate],
    hint: candidate === edge ? "current" : undefined,
    onSelect: () => useDockStore.getState().setEdge(id, candidate),
  }));

  return (
    <span
      style={{ position: "relative", display: "inline-flex" }}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        aria-label={`Move ${label} panel`}
        title="Move panel to an edge"
        aria-haspopup="menu"
        aria-expanded={pos !== null}
        onClick={(e) => {
          e.stopPropagation();
          if (pos) {
            setPos(null);
            return;
          }
          const r = e.currentTarget.getBoundingClientRect();
          setPos({ x: r.left, y: r.bottom });
        }}
        style={{
          background: "transparent",
          border: "none",
          color: "var(--ui-text-dim)",
          cursor: "pointer",
          padding: "0 2px",
          fontFamily: "inherit",
          fontSize: 12,
          lineHeight: 1,
        }}
      >
        ⤢
      </button>
      {pos && (
        <ContextMenu
          key={`${pos.x}:${pos.y}:${edge}`}
          x={pos.x}
          y={pos.y}
          scale={scale}
          items={items}
          onClose={() => setPos(null)}
        />
      )}
    </span>
  );
}

/** A draggable header bar for a panel that has no header of its own (the
 *  browser pane, whose top would sit under the native webview). */
export function DockBar({ id, label }: { id: DockPanelId; label: string }) {
  return (
    <div
      data-dock-bar={id}
      onMouseDown={(e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        beginDockDrag(id, e);
      }}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 6,
        padding: "4px 12px",
        background: "var(--chrome-bg-deep)",
        borderBottom: "1px solid var(--chrome-border)",
        color: "var(--ui-text-secondary)",
        fontFamily: "var(--ui-mono)",
        fontSize: 12,
        cursor: "grab",
        userSelect: "none",
        flexShrink: 0,
        whiteSpace: "nowrap",
        overflow: "hidden",
      }}
    >
      <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>⬚ {label}</span>
      <span style={{ marginLeft: "auto", display: "inline-flex" }}>
        <DockMenuButton id={id} />
      </span>
    </div>
  );
}

/** The drag-in-flight overlay: four translucent edge targets, the one under
 *  the pointer highlighted, in layout px over the window. */
export function DockDropZones() {
  const drag = useDockStore((s) => s.drag);
  const scale = useSettingsStore((s) => s.uiScalePercent) / 100;
  if (!drag) return null;
  const w = window.innerWidth / scale;
  const h = window.innerHeight / scale;
  return (
    <div
      data-testid="dock-drop-zones"
      style={{ position: "fixed", inset: 0, zIndex: 9998, pointerEvents: "none" }}
    >
      {DOCK_EDGES.map((candidate) => {
        const r = edgeDropRect(candidate, w, h);
        const active = drag.target === candidate;
        return (
          <div
            key={candidate}
            data-dock-zone={candidate}
            data-active={active ? "true" : undefined}
            style={{
              position: "absolute",
              left: r.left,
              top: r.top,
              width: r.width,
              height: r.height,
              background: active ? "var(--ui-accent-primary)" : "var(--ui-control-surface)",
              opacity: active ? 0.28 : 0.12,
              border: active ? "2px solid var(--ui-accent-primary)" : "none",
              boxSizing: "border-box",
            }}
          />
        );
      })}
    </div>
  );
}
