import { useEffect, useMemo, useRef, useState, Children, Fragment, isValidElement, type ReactNode } from "react";
import { computeDockLayout, type DockDividerRect, type DockPanelId } from "../lib/dock";
import { useDockStore } from "../stores/dock";
import { useSettingsStore } from "../stores/settings";
import { PanelResizeHandle } from "./PanelResizeHandle";
import { useDockDivider } from "../hooks/useDockDivider";

/** Marks a child of DockFrame as a dockable panel rather than centre content.
 *  The frame reads `id` off the element's props, so the function body ignores it. */
export function DockSlot({ children }: { id: DockPanelId; children: ReactNode }) {
  return <>{children}</>;
}

export interface DockFrameProps {
  /** Panels this frame hosts, in the order their React nodes are created. */
  hosted: DockPanelId[];
  /** Mounted but absent right now (a browser pane on a background tab, no
   *  subagents running): left out of the layout, kept mounted. */
  hidden?: Partial<Record<DockPanelId, boolean>>;
  /** DockSlot elements for the hosted panels, plus the centre content. */
  children: ReactNode;
  testId?: string;
}

/**
 * A frame of dockable panels around its centre content. Panel boxes are
 * positioned from `computeDockLayout` in one flat list, so a panel marked by
 * DockSlot keeps its React identity and DOM parent when it moves to another
 * edge. Top/bottom panels stack as rows, each sizing itself with its own
 * divider; left/right panels share one strip width and stack at equal height
 * with a single divider facing the centre.
 *
 * Sizes are kept in layout px: the frame sits inside App's zoom wrapper, so a
 * screen-px measurement is divided by the UI scale.
 */
export function DockFrame({ hosted, hidden, children, testId }: DockFrameProps) {
  const prefs = useDockStore((s) => s.panels);
  const frameRef = useRef<HTMLDivElement>(null);
  const contentRefs = useRef<Partial<Record<DockPanelId, HTMLDivElement | null>>>({});
  const boxRefs = useRef<Partial<Record<DockPanelId, HTMLDivElement | null>>>({});
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [heights, setHeights] = useState<Partial<Record<DockPanelId, number>>>({});
  const hostedKey = hosted.join(",");

  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const measure = () => {
      const factor = useSettingsStore.getState().uiScalePercent / 100;
      const r = el.getBoundingClientRect();
      const w = r.width / factor;
      const h = r.height / factor;
      setBox((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    measure();
    window.addEventListener("resize", measure);
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    return () => {
      window.removeEventListener("resize", measure);
      ro?.disconnect();
    };
  }, []);

  // Natural content height per panel, for a top/bottom row with no explicit
  // size. Observed on the content wrapper, which is never height-clipped.
  useEffect(() => {
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const next: Partial<Record<DockPanelId, number>> = {};
      for (const entry of entries) {
        const el = entry.target as HTMLElement;
        const id = el.getAttribute("data-dock-content") as DockPanelId | null;
        if (!id) continue;
        next[id] = el.offsetHeight;
      }
      if (Object.keys(next).length === 0) return;
      setHeights((prev) => {
        let changed = false;
        for (const id of Object.keys(next) as DockPanelId[]) {
          if (prev[id] !== next[id]) changed = true;
        }
        return changed ? { ...prev, ...next } : prev;
      });
    });
    for (const id of hostedKey.split(",") as DockPanelId[]) {
      const el = contentRefs.current[id];
      if (el) ro.observe(el);
    }
    return () => ro.disconnect();
  }, [hostedKey]);

  const slotOf = new Map<DockPanelId, ReactNode>();
  const center: ReactNode[] = [];
  Children.forEach(children, (child, i) => {
    if (isValidElement(child) && child.type === DockSlot) {
      const id = (child.props as { id: DockPanelId }).id;
      slotOf.set(id, child);
    } else {
      center.push(<Fragment key={`center-${i}`}>{child}</Fragment>);
    }
  });

  const hiddenKey = hosted.map((id) => (hidden?.[id] ? "1" : "0")).join("");
  const layout = useMemo(
    () =>
      computeDockLayout(
        box.w,
        box.h,
        prefs,
        hosted,
        (id) => hosted.includes(id) && !hidden?.[id],
        (id) => heights[id],
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [box.w, box.h, prefs, hostedKey, hiddenKey, heights],
  );

  const rectOf = new Map(layout.panels.map((r) => [r.id, r] as const));
  const fills = (r: { edge: string; fixed: boolean }) =>
    r.fixed || r.edge === "left" || r.edge === "right";

  return (
    <div
      ref={frameRef}
      data-testid={testId}
      style={{ position: "relative", flex: 1, minWidth: 0, minHeight: 0, overflow: "hidden" }}
    >
      {hosted.map((id) => {
        const r = rectOf.get(id);
        return (
          <div
            key={id}
            ref={(el) => {
              boxRefs.current[id] = el;
            }}
            data-dock-panel={id}
            data-dock-edge={r?.edge}
            style={
              r
                ? {
                    position: "absolute",
                    left: r.left,
                    top: r.top,
                    width: r.width,
                    height: r.height,
                    display: "flex",
                    flexDirection: "column",
                    minWidth: 0,
                    minHeight: 0,
                    overflow: r.fixed ? "auto" : "hidden",
                  }
                : { display: "none" }
            }
          >
            <div
              data-dock-content={id}
              ref={(el) => {
                contentRefs.current[id] = el;
              }}
              style={{
                display: "flex",
                flexDirection: "column",
                minWidth: 0,
                minHeight: 0,
                width: "100%",
                // A horizontal row with no explicit size keeps its natural
                // height (the measured value `computeDockLayout` positions
                // it from); anything else fills its box and scrolls inside it.
                flex: r && fills(r) ? "1 1 auto" : "0 0 auto",
              }}
            >
              {slotOf.get(id)}
            </div>
          </div>
        );
      })}

      {layout.dividers.map((d) => (
        <DockDivider
          key={`${d.edge}:${d.id}`}
          divider={d}
          measureHeight={(id) => boxRefs.current[id]?.offsetHeight ?? 0}
        />
      ))}

      <div
        data-dock-center=""
        style={{
          position: "absolute",
          left: layout.center.left,
          top: layout.center.top,
          right: layout.center.right,
          bottom: layout.center.bottom,
          display: "flex",
          flexDirection: "column",
          minWidth: 0,
          minHeight: 0,
        }}
      >
        {center}
      </div>
    </div>
  );
}

function DockDivider({
  divider,
  measureHeight,
}: {
  divider: DockDividerRect;
  measureHeight: (id: DockPanelId) => number;
}) {
  const handle = useDockDivider({
    id: divider.id,
    edge: divider.edge,
    ids: divider.ids,
    measure: () => measureHeight(divider.id),
  });
  return (
    <div
      data-dock-divider={divider.id}
      data-dock-edge={divider.edge}
      style={{
        position: "absolute",
        left: divider.left,
        top: divider.top,
        width: divider.width,
        height: divider.height,
        display: "flex",
        zIndex: 3,
      }}
    >
      <PanelResizeHandle {...handle} />
    </div>
  );
}
