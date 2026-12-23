import { useEffect, useMemo, useState } from "react";
import { useShallow } from "zustand/shallow";
import { useDomainStore } from "../stores/domain";
import { useUiStore } from "../stores/ui";
import { describeTab, overviewGridColumns, tabKindGlyph } from "../lib/overview";
import { tabSnapshotRegistry } from "../lib/tabSnapshot";
import { useFocusTrap } from "../hooks/useFocusTrap";

// Refresh rate for live thumbnails while the overlay is open.
const SNAPSHOT_REFRESH_MS = 1000;

// Mission Control-style grid of every open tab (live text thumbnail + project/kind/title).
// An OVERLAY: never mutates `tabs`/`activeTabId` on open — panes underneath stay mounted.
// A block click calls setActive, which switches and also clears overviewActive.
export default function Overview() {
  const projects = useDomainStore((s) => s.projects);
  const { tabs, activeTabId, setActive, closeOverview } = useUiStore(
    useShallow((s) => ({
      tabs: s.tabs,
      activeTabId: s.activeTabId,
      setActive: s.setActive,
      closeOverview: s.closeOverview,
    })),
  );

  // Traps Tab and steals initial focus (container, no
  // focusable descendant matched data-autofocus).
  const containerRef = useFocusTrap(true);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  // Render nudge: the snapshot registry mutates outside React state.
  const [, setTick] = useState(0);
  useEffect(() => {
    const interval = setInterval(() => setTick((t) => t + 1), SNAPSHOT_REFRESH_MS);
    return () => clearInterval(interval);
  }, []);

  const columns = useMemo(() => overviewGridColumns(tabs.length), [tabs.length]);

  const handleSelect = (tabId: string) => {
    setActive(tabId);
  };

  return (
    <div
      ref={containerRef}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          closeOverview();
        }
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 20,
        display: "flex",
        flexDirection: "column",
        background: "var(--chrome-bg-main)",
        outline: "none",
      }}
      role="dialog"
      aria-label="Tab overview"
      aria-modal="true"
    >
      <div
        style={{
          display: "flex",
          alignItems: "baseline",
          gap: 8,
          padding: "12px 16px",
          borderBottom: "1px solid var(--ui-control-surface)",
          flexShrink: 0,
        }}
      >
        <span style={{ color: "var(--ui-text-primary)", fontSize: 15, fontWeight: 600 }}>
          Overview
        </span>
        <span style={{ color: "var(--ui-text-dim)", fontSize: 11 }}>
          {tabs.length} open {tabs.length === 1 ? "tab" : "tabs"} · Esc to return
        </span>
      </div>

      {tabs.length === 0 ? (
        <div
          style={{
            flex: 1,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "var(--ui-text-dim)",
            fontSize: 13,
          }}
        >
          No open tabs
        </div>
      ) : (
        <div
          style={{
            flex: 1,
            display: "grid",
            gridTemplateColumns: `repeat(${columns}, 1fr)`,
            gridAutoRows: "1fr",
            gap: 12,
            padding: 16,
            minHeight: 0,
            overflowY: "auto",
          }}
          role="list"
          aria-label="Open tabs"
        >
          {tabs.map((tab) => {
            const d = describeTab(tab, projects);
            const snapshot = tabSnapshotRegistry.get(tab.id)?.() ?? null;
            const isActive = activeTabId === tab.id;
            const isHovered = hoveredId === tab.id;
            return (
              <div
                key={tab.id}
                role="button"
                tabIndex={0}
                aria-label={`Switch to ${d.projectName} — ${d.title}`}
                aria-current={isActive ? "true" : undefined}
                onClick={() => handleSelect(tab.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    handleSelect(tab.id);
                  }
                }}
                onMouseEnter={() => setHoveredId(tab.id)}
                onMouseLeave={() => setHoveredId((prev) => (prev === tab.id ? null : prev))}
                onFocus={() => setHoveredId(tab.id)}
                onBlur={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                    setHoveredId((prev) => (prev === tab.id ? null : prev));
                  }
                }}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  minHeight: 0,
                  borderRadius: 8,
                  border: isActive
                    ? "2px solid var(--ui-accent-primary)"
                    : "1px solid var(--ui-control-surface)",
                  background: "var(--chrome-bg-deep)",
                  cursor: "pointer",
                  overflow: "hidden",
                  outline: isHovered ? "1px solid var(--ui-accent-primary)" : "none",
                }}
              >
                {/* Header: kind glyph · project · title */}
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    padding: "6px 10px",
                    background: "var(--chrome-bg-surface)",
                    borderBottom: "1px solid var(--ui-control-surface)",
                    flexShrink: 0,
                  }}
                >
                  <span
                    style={{ color: "var(--ui-text-muted)", fontSize: 12, flexShrink: 0 }}
                    aria-hidden="true"
                  >
                    {tabKindGlyph(d.kind)}
                  </span>
                  <span
                    style={{
                      color: "var(--ui-text-primary)",
                      fontSize: 12,
                      fontWeight: 600,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                      flexShrink: 0,
                      maxWidth: "55%",
                    }}
                  >
                    {d.projectName}
                  </span>
                  <span
                    style={{
                      color: "var(--ui-text-muted)",
                      fontSize: 11,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                      minWidth: 0,
                    }}
                  >
                    {d.title}
                  </span>
                </div>

                {/* Body: live thumbnail, or a metadata fallback */}
                <div style={{ flex: 1, minHeight: 0, position: "relative", overflow: "hidden" }}>
                  {snapshot && snapshot.length > 0 ? (
                    <pre
                      aria-hidden="true"
                      style={{
                        margin: 0,
                        padding: "8px 10px",
                        fontFamily: "var(--ui-mono)",
                        fontSize: 9,
                        lineHeight: 1.25,
                        color: "var(--ui-text-muted)",
                        whiteSpace: "pre",
                        overflow: "hidden",
                        height: "100%",
                      }}
                    >
                      {snapshot.join("\n")}
                    </pre>
                  ) : (
                    <div
                      style={{
                        height: "100%",
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: 4,
                        padding: "8px 12px",
                        color: "var(--ui-text-dim)",
                        fontSize: 10,
                        fontStyle: "italic",
                        textAlign: "center",
                      }}
                    >
                      {d.subtitle ? (
                        <span
                          style={{
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            display: "-webkit-box",
                            WebkitLineClamp: 4,
                            WebkitBoxOrient: "vertical",
                          }}
                        >
                          {d.subtitle}
                        </span>
                      ) : (
                        <span>No preview</span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
