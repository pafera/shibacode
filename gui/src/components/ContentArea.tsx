import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useShallow } from "zustand/shallow";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
} from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { Tab } from "../types";
import { useUiStore } from "../stores/ui";
import { useSettingsStore } from "../stores/settings";
import {
  collectRects,
  findPane,
  paneOfTab,
  type DividerRect,
  type Rect,
  type SplitDir,
} from "../lib/layout";
import TabBar, { TAB_BAR_HEIGHT } from "./TabBar";
import { ContextMenu, type MenuItem } from "./ContextMenu";
import { ConversationPane } from "./ConversationPane";
import { ErrorBoundary } from "./ErrorBoundary";
import SettingsTab from "./SettingsTab";
import RecentSessionsPanel from "./RecentSessionsPanel";

// xterm is only needed once a terminal tab is opened; lazy so its
// chunk isn't fetched by users who never open one.
const TerminalTab = lazy(() => import("./TerminalTab"));

const HANDLE_WIDTH = 4;
const PANE_DROP_PREFIX = "pane:";
const paneDropId = (paneId: string) => `${PANE_DROP_PREFIX}${paneId}`;
const isPaneDropId = (id: string) => id.startsWith(PANE_DROP_PREFIX);
const pct = (f: number) => `${(f * 100).toFixed(4)}%`;

interface DividerDrag {
  splitId: string;
  dir: SplitDir;
  /** The split's own box, in fractions of the content area. */
  rect: Rect;
  /** The content area's screen box at drag start, so ratios need no measuring. */
  box: DOMRect;
}

/**
 * The content area: one or more sections laid out by `layout`, each with its
 * own tab bar. Every tab pane stays mounted for the life of its tab — moving a
 * tab between sections must not remount it, or a terminal would lose its PTY
 * and its scrollback — so the panes are a flat list positioned over the rect
 * their section occupies.
 */
export default function ContentArea() {
  const { layout, focusedPaneId, tabs } = useUiStore(
    useShallow((s) => ({ layout: s.layout, focusedPaneId: s.focusedPaneId, tabs: s.tabs })),
  );
  const scale = useSettingsStore((s) => s.uiScalePercent) / 100;
  const containerRef = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; paneId: string } | null>(null);
  const [drag, setDrag] = useState<DividerDrag | null>(null);

  const { panes, dividers } = useMemo(() => collectRects(layout), [layout]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  // A tab chip wins over the section box it sits in — otherwise every in-pane
  // reorder would resolve to "the end of this section". The box is the
  // fallback, so a tab can be dropped anywhere in another section.
  const collisionDetection: CollisionDetection = (args) => {
    const hits = pointerWithin(args);
    const chips = hits.filter((c) => !isPaneDropId(String(c.id)));
    if (chips.length > 0) {
      const ids = new Set(chips.map((c) => c.id));
      return closestCenter({
        ...args,
        droppableContainers: args.droppableContainers.filter((c) => ids.has(c.id)),
      });
    }
    const paneHit = hits.find((c) => isPaneDropId(String(c.id)));
    return paneHit ? [paneHit] : [];
  };

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over) return;
    const tabId = String(active.id);
    const overId = String(over.id);
    const ui = useUiStore.getState();
    if (isPaneDropId(overId)) {
      ui.moveTabToPane(tabId, overId.slice(PANE_DROP_PREFIX.length));
      return;
    }
    if (overId === tabId) return;
    const to = paneOfTab(ui.layout, overId);
    if (!to) return;
    // Same index math for a reorder and a move: `moveTabToPane` removes then
    // inserts, which is what arrayMove does.
    ui.moveTabToPane(tabId, to.id, to.tabIds.indexOf(overId));
  };

  const startDividerDrag = (e: React.MouseEvent, d: DividerRect) => {
    e.preventDefault();
    const box = containerRef.current?.getBoundingClientRect();
    if (!box) return;
    setDrag({ splitId: d.splitId, dir: d.dir, rect: d.rect, box });
  };

  useEffect(() => {
    if (!drag) return;
    const onMove = (e: MouseEvent) => {
      const { box, rect, dir } = drag;
      const ratio =
        dir === "row"
          ? (e.clientX - box.left - rect.x * box.width) / (rect.w * box.width)
          : (e.clientY - box.top - rect.y * box.height) / (rect.h * box.height);
      useUiStore.getState().setSplitRatio(drag.splitId, ratio);
    };
    const onUp = () => setDrag(null);
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [drag]);

  const openMenu = (e: React.MouseEvent, paneId: string) => {
    const target = e.target as HTMLElement | null;
    // Leave the native menu alone over text the user may want to paste into,
    // and over a selection they may want to copy.
    if (target?.closest("input, textarea, [contenteditable='true']")) return;
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed && selection.toString().trim() !== "") return;
    e.preventDefault();
    e.stopPropagation();
    useUiStore.getState().focusPane(paneId);
    setMenu({ x: e.clientX, y: e.clientY, paneId });
  };

  const menuPane = menu ? findPane(layout, menu.paneId) : null;
  const menuTab = menuPane?.activeTabId ? tabs.find((t) => t.id === menuPane.activeTabId) : undefined;
  // Settings is a singleton tab and has no session to spawn a second of.
  const canSplit = menuTab !== undefined && menuTab.kind !== "settings";
  const spawnHint = menuTab?.kind === "terminal" ? "new terminal" : "new chat";
  const menuItems: MenuItem[] = menu
    ? [
        {
          label: "Split right",
          hint: canSplit ? spawnHint : undefined,
          disabled: !canSplit,
          onSelect: () => useUiStore.getState().splitPane(menu.paneId, "row"),
        },
        {
          label: "Split down",
          hint: canSplit ? spawnHint : undefined,
          disabled: !canSplit,
          onSelect: () => useUiStore.getState().splitPane(menu.paneId, "column"),
        },
      ]
    : [];

  return (
    <div
      ref={containerRef}
      style={{
        flex: 1,
        position: "relative",
        overflow: "hidden",
        minWidth: 0,
        minHeight: 0,
        display: "flex",
        flexDirection: "column",
      }}
    >
      <DndContext sensors={sensors} collisionDetection={collisionDetection} onDragEnd={handleDragEnd}>
        {tabs.length === 0 && <RecentSessionsPanel />}

        {/* Section boxes are absolutely positioned over the whole area, so with
            no tabs they would paint on top of the empty-state panel above and
            swallow every click on a recent-session row. */}
        {tabs.length > 0 && [...panes.entries()].map(([paneId, rect]) => {
          const pane = findPane(layout, paneId);
          if (!pane) return null;
          const paneTabs = pane.tabIds
            .map((id) => tabs.find((t) => t.id === id))
            .filter((t): t is Tab => t !== undefined);
          return (
            <PaneSlot
              key={paneId}
              paneId={paneId}
              rect={rect}
              focused={paneId === focusedPaneId}
              tabs={paneTabs}
              activeTabId={pane.activeTabId}
              onContextMenu={openMenu}
            />
          );
        })}

        {/* Panes stay mounted (terminal scrollback survives section moves);
            visibility toggles via display. */}
        {tabs.map((tab) => {
          const pane = paneOfTab(layout, tab.id);
          const rect = pane ? panes.get(pane.id) : undefined;
          if (!pane || !rect) return null;
          return (
            <TabPane
              key={tab.id}
              tab={tab}
              paneId={pane.id}
              rect={rect}
              isActive={pane.activeTabId === tab.id}
              onContextMenu={openMenu}
            />
          );
        })}

        {dividers.map((d) => (
          <Divider key={d.splitId} divider={d} onStart={startDividerDrag} />
        ))}
      </DndContext>

      {/* The native webview and any child iframe swallow mousemove, so cover
          everything while a divider is being dragged. */}
      {drag && (
        <div
          style={{
            position: "fixed",
            left: 0,
            top: 0,
            right: 0,
            bottom: 0,
            zIndex: 9999,
            cursor: drag.dir === "row" ? "col-resize" : "row-resize",
          }}
        />
      )}

      {menu && (
        <ContextMenu
          key={`${menu.x}:${menu.y}:${menu.paneId}`}
          x={menu.x}
          y={menu.y}
          scale={scale}
          items={menuItems}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}

interface PaneSlotProps {
  paneId: string;
  rect: Rect;
  focused: boolean;
  tabs: Tab[];
  activeTabId: string | null;
  onContextMenu: (e: React.MouseEvent, paneId: string) => void;
}

/** A section's box: its tab bar, plus the drop target for a tab dragged in. */
function PaneSlot({ paneId, rect, focused, tabs, activeTabId, onContextMenu }: PaneSlotProps) {
  const { setNodeRef, isOver } = useDroppable({ id: paneDropId(paneId) });

  return (
    <div
      ref={setNodeRef}
      data-testid="pane-slot"
      style={{
        position: "absolute",
        left: pct(rect.x),
        top: pct(rect.y),
        width: pct(rect.w),
        height: pct(rect.h),
        display: "flex",
        flexDirection: "column",
        minWidth: 0,
        minHeight: 0,
        // Lifts the drop outline over the tab panes, which are siblings drawn
        // after this box.
        zIndex: isOver ? 2 : undefined,
        outline: isOver ? "1px solid var(--ui-accent-primary)" : undefined,
        outlineOffset: -1,
      }}
      onMouseDownCapture={() => useUiStore.getState().focusPane(paneId)}
      onContextMenu={(e) => onContextMenu(e, paneId)}
    >
      <TabBar tabs={tabs} activeTabId={activeTabId} isFocused={focused} />
    </div>
  );
}

interface TabPaneProps {
  tab: Tab;
  paneId: string;
  rect: Rect;
  isActive: boolean;
  onContextMenu: (e: React.MouseEvent, paneId: string) => void;
}

function TabPane({ tab, paneId, rect, isActive, onContextMenu }: TabPaneProps) {
  return (
    <div
      style={{
        position: "absolute",
        left: pct(rect.x),
        top: `calc(${pct(rect.y)} + ${TAB_BAR_HEIGHT}px)`,
        width: pct(rect.w),
        height: `calc(${pct(rect.h)} - ${TAB_BAR_HEIGHT}px)`,
        display: isActive ? "flex" : "none",
      }}
      onMouseDownCapture={() => useUiStore.getState().focusPane(paneId)}
      onContextMenu={(e) => onContextMenu(e, paneId)}
    >
      {tab.kind === "settings" && <SettingsTab cwd={tab.cwd} />}

      {tab.kind === "terminal" && (
        <Suspense
          fallback={
            <div style={{ fontSize: 11, color: "var(--ui-text-muted)", padding: 12 }}>Loading…</div>
          }
        >
          <TerminalTab tabId={tab.id} cwd={tab.cwd} active={isActive} />
        </Suspense>
      )}

      {/* Wrap per-tab so one tab's render throw only fallback-shows that tab,
          never blanks the app shell or other tabs. */}
      {tab.kind === "conversation" && (
        <ErrorBoundary label={tab.title ?? "Conversation"}>
          <ConversationPane tab={tab} />
        </ErrorBoundary>
      )}
    </div>
  );
}

interface DividerProps {
  divider: DividerRect;
  onStart: (e: React.MouseEvent, divider: DividerRect) => void;
}

function Divider({ divider, onStart }: DividerProps) {
  const { dir, x, y, rect } = divider;
  const style: React.CSSProperties =
    dir === "row"
      ? {
          position: "absolute",
          left: `calc(${pct(x)} - ${HANDLE_WIDTH / 2}px)`,
          top: pct(y),
          width: HANDLE_WIDTH,
          height: pct(rect.h),
          cursor: "col-resize",
          background: "var(--ui-control-surface)",
          zIndex: 1,
        }
      : {
          position: "absolute",
          left: pct(rect.x),
          top: `calc(${pct(y)} - ${HANDLE_WIDTH / 2}px)`,
          width: pct(rect.w),
          height: HANDLE_WIDTH,
          cursor: "row-resize",
          background: "var(--ui-control-surface)",
          zIndex: 1,
        };

  return (
    <div
      role="separator"
      aria-orientation={dir === "row" ? "vertical" : "horizontal"}
      style={style}
      onMouseDown={(e) => onStart(e, divider)}
    />
  );
}
