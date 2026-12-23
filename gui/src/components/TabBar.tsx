import { useState } from "react";
import { useShallow } from "zustand/shallow";
import { SortableContext, horizontalListSortingStrategy, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Tab } from "../types";
import { useUiStore } from "../stores/ui";
import { Tooltip } from "./Tooltip";
import { baseName } from "../lib/path";

const TAB_ACTIVE_FG = "var(--ui-accent-selected)";
const TAB_ACTIVE_FG_UNFOCUSED = "var(--ui-text-muted)";
const TAB_HOVER_BG = "var(--ui-hover-bg)";
const TAB_HOVER_FG = "var(--ui-hover-text)";

/** Row height, in px. The content area positions panes below it by this
 *  constant, so the bar's box is pinned rather than content-sized. */
export const TAB_BAR_HEIGHT = 41;

interface TabBarProps {
  /** This section's tabs, in the section's own order. */
  tabs: Tab[];
  /** This section's active tab — not the app-wide one. */
  activeTabId: string | null;
  /** False for every section but the focused one; dims the active-tab accent. */
  isFocused: boolean;
}

/**
 * One section's tab strip. The DndContext lives in ContentArea so a drag can
 * cross sections; this component only contributes a SortableContext.
 */
export default function TabBar({ tabs, activeTabId, isFocused }: TabBarProps) {
  const { setActive, closeTab } = useUiStore(
    useShallow((s) => ({ setActive: s.setActive, closeTab: s.closeTab })),
  );
  const [hoveredTabId, setHoveredTabId] = useState<string | null>(null);

  if (tabs.length === 0) return null;

  return (
    <SortableContext items={tabs.map((t) => t.id)} strategy={horizontalListSortingStrategy}>
      <div
        role="tablist"
        style={{
          display: "flex",
          height: TAB_BAR_HEIGHT,
          boxSizing: "border-box",
          alignItems: "stretch",
          background: "var(--chrome-bg-surface)",
          borderBottom: "1px solid var(--ui-control-surface)",
          overflowX: "auto",
          flexShrink: 0,
        }}
      >
        {tabs.map((tab) => {
          const isActive = activeTabId === tab.id;
          const isHovered = hoveredTabId === tab.id;
          // Inactive tabs use the low-emphasis "inactive" status slot, mirroring shibaterm.
          const fg = isHovered
            ? TAB_HOVER_FG
            : isActive
              ? isFocused
                ? TAB_ACTIVE_FG
                : TAB_ACTIVE_FG_UNFOCUSED
              : "var(--ui-status-inactive)";
          return (
            <SortableTab
              key={tab.id}
              tab={tab}
              isActive={isActive}
              isHovered={isHovered}
              fg={fg}
              onActivate={() => setActive(tab.id)}
              onHoverEnter={() => setHoveredTabId(tab.id)}
              onHoverLeave={() => setHoveredTabId((cur) => (cur === tab.id ? null : cur))}
              onClose={() => closeTab(tab.id)}
            />
          );
        })}
      </div>
    </SortableContext>
  );
}

interface SortableTabProps {
  tab: Tab;
  isActive: boolean;
  isHovered: boolean;
  fg: string;
  onActivate: () => void;
  onHoverEnter: () => void;
  onHoverLeave: () => void;
  onClose: () => void;
}

function SortableTab({ tab, isActive, isHovered, fg, onActivate, onHoverEnter, onHoverLeave, onClose }: SortableTabProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: tab.id });

  const kindIcon = tab.kind === "conversation" ? "💬" : ">";
  const isTerminal = tab.kind === "terminal";

  const style: React.CSSProperties = {
    padding: "6px 14px",
    fontSize: 11,
    cursor: isDragging ? "grabbing" : "pointer",
    whiteSpace: "nowrap",
    display: "flex",
    alignItems: "center",
    gap: 6,
    borderTop: isActive ? "2px solid var(--ui-accent-selected)" : "2px solid transparent",
    color: fg,
    background: isHovered ? TAB_HOVER_BG : isActive ? "var(--chrome-bg-surface)" : undefined,
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
    zIndex: isDragging ? 1 : undefined,
    touchAction: "none",
    fontFamily: "var(--ui-mono)",
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      onClick={onActivate}
      onMouseEnter={onHoverEnter}
      onMouseLeave={onHoverLeave}
      {...attributes}
      {...listeners}
      role="tab"
      aria-selected={isActive}
      aria-label={`${tab.kind} tab: ${tab.fullPreview ?? tab.title}`}
    >
      {/* Terminal glyph uses the "info" status accent, like shibaterm's marker; conversation emoji stays dimmed. */}
      <span
        style={{
          fontSize: 10,
          opacity: isTerminal ? 1 : 0.6,
          color: isTerminal ? "var(--ui-status-info)" : undefined,
        }}
      >
        {kindIcon}
      </span>
      <Tooltip content={tab.fullPreview ?? tab.title} placement="bottom" style={{ maxWidth: 140, overflow: "hidden" }}>
      <div
        style={{
          maxWidth: 140,
          overflow: "hidden",
          display: "flex",
          flexDirection: "column",
          lineHeight: 1.3,
        }}
      >
        <span
          style={{
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            fontWeight: 600,
          }}
        >
          {tab.title}
        </span>
        <span
          style={{
            fontSize: 9,
            opacity: 0.6,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {baseName(tab.cwd)}
        </span>
      </div>
      </Tooltip>
      <span
        style={{
          color: fg,
          fontSize: 16,
          lineHeight: 1,
          marginLeft: 2,
          cursor: "pointer",
          padding: "2px 4px",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
        }}
        onClick={(e) => { e.stopPropagation(); onClose(); }}
        onPointerDown={(e) => e.stopPropagation()}
        aria-label={`Close ${tab.title}`}
      >
        ×
      </span>
    </div>
  );
}
