import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { listDirectory } from "../bridge/commands";
import type { DirEntry } from "../types";
import { dialogBody, dialogPanel } from "./dialogChrome";
import { Tooltip } from "./Tooltip";
import { joinPath, parentDir, pathRoot, pathSegments } from "../lib/path";

interface Props {
  cwd: string;
  onSelect: (paths: string[]) => void;
  onClose: () => void;
  filter?: "files" | "directories" | "all";
  initialChecked?: string[];
}

function humanSize(bytes: number): string {
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const v = bytes / 1024 ** i;
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}

const HIGHLIGHT_BG = "var(--ui-hover-bg)";
const HIGHLIGHT_OUTLINE = "1px solid var(--ui-accent-primary)";

type NavRow =
  | { kind: "parent"; path: string; isDir: true }
  | { kind: "entry"; path: string; isDir: boolean; name: string; size: number };

export function FileBrowserPanel({ cwd, onSelect, onClose, filter = "all", initialChecked }: Props) {
  const [currentPath, setCurrentPath] = useState(cwd);
  const [entries, setEntries] = useState<DirEntry[]>([]);
  const [checked, setChecked] = useState<Set<string>>(new Set(initialChecked));
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [highlightIndex, setHighlightIndex] = useState<number | null>(null);
  const [rangeAnchor, setRangeAnchor] = useState<string | null>(null);
  const filterInputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const highlightedRowRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    filterInputRef.current?.focus();
  }, []);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [onClose]);

  const loadDir = useCallback(async (path: string) => {
    setLoading(true);
    setError(null);
    setEntries([]);
    try {
      const result = await listDirectory(path);
      setEntries(result);
    } catch (err) {
      setError(String(err));
      setEntries([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDir(currentPath);
  }, [currentPath, loadDir]);

  const filteredByType = useMemo(
    () =>
      filter === "all" ? entries
        : filter === "directories" ? entries.filter(e => e.is_dir)
        : entries.filter(e => e.is_file),
    [entries, filter]
  );

  const visibleEntries = useMemo(
    () =>
      searchQuery
        ? filteredByType.filter(e => e.name.toLowerCase().includes(searchQuery.toLowerCase()))
        : filteredByType,
    [filteredByType, searchQuery]
  );

  const segments = pathSegments(currentPath);
  // The root crumb: "C:" for C:/Users/ada, "/" for a Unix root.
  const root = pathRoot(currentPath);
  const rootLabel = root.replace(/[\\/]+$/, "") || root || "/";
  const parent = parentPath();

  const navRows = useMemo(() => {
    const rows: NavRow[] = [];
    if (parent) rows.push({ kind: "parent", path: parent, isDir: true });
    for (const entry of visibleEntries) {
      rows.push({ kind: "entry", path: entry.path, isDir: entry.is_dir, name: entry.name, size: entry.size });
    }
    return rows;
  }, [visibleEntries, currentPath]);

  useEffect(() => {
    if (navRows.length === 0) {
      setHighlightIndex(null);
    } else if (highlightIndex !== null && highlightIndex >= navRows.length) {
      setHighlightIndex(navRows.length - 1);
    }
  }, [navRows, highlightIndex]);

  // navigateTo nulls the highlight; onFocus won't refire if the listbox kept focus, so restore it here.
  useEffect(() => {
    if (highlightIndex === null && document.activeElement === listRef.current && navRows.length > 0) {
      setHighlightIndex(0);
    }
  }, [navRows, highlightIndex]);

  useEffect(() => {
    if (highlightIndex === null || document.activeElement !== listRef.current) return;
    highlightedRowRef.current?.scrollIntoView({ block: "nearest" });
  }, [highlightIndex]);

  function navigateTo(path: string) {
    setChecked(new Set());
    setSearchQuery("");
    setHighlightIndex(null);
    setRangeAnchor(null);
    setCurrentPath(path);
  }

  function toggleCheck(path: string) {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return next;
    });
  }

  function parentPath(): string | null {
    return parentDir(currentPath);
  }

  function handlePanelKeyDown(e: React.KeyboardEvent) {
    const target = e.target as HTMLElement;

    // Enter submits if anything is checked (not on a focused <button>); else navigates ".." like Left/Right.
    if (e.key === "Enter") {
      if (target.tagName === "BUTTON") return;
      if (checked.size > 0) {
        e.preventDefault();
        onSelect(Array.from(checked));
        onClose();
        return;
      }
      const row = highlightIndex !== null ? navRows[highlightIndex] : undefined;
      if (row?.kind === "parent") {
        e.preventDefault();
        navigateTo(row.path);
      }
      return;
    }

    // Other keys act only while the entry list has focus.
    if (e.target !== listRef.current || navRows.length === 0) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightIndex((i) => (i === null ? 0 : Math.min(i + 1, navRows.length - 1)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightIndex((i) => (i === null ? 0 : Math.max(i - 1, 0)));
    } else if (e.key === "ArrowLeft") {
      if (parent) {
        e.preventDefault();
        navigateTo(parent);
      }
    } else if (e.key === "ArrowRight") {
      const row = highlightIndex !== null ? navRows[highlightIndex] : undefined;
      if (row?.isDir) {
        e.preventDefault();
        navigateTo(row.path);
      }
    } else if (e.key === " ") {
      e.preventDefault();
      const row = highlightIndex !== null ? navRows[highlightIndex] : undefined;
      if (!row || row.kind === "parent") return; // ".." is not selectable
      if (e.shiftKey) {
        // Additive range select from the Space anchor to the highlight.
        const anchorIdx = rangeAnchor
          ? navRows.findIndex((r) => r.kind === "entry" && r.path === rangeAnchor)
          : -1;
        if (anchorIdx === -1) {
          setChecked((prev) => new Set(prev).add(row.path)); // no anchor yet
        } else {
          const [lo, hi] = anchorIdx <= highlightIndex!
            ? [anchorIdx, highlightIndex!]
            : [highlightIndex!, anchorIdx];
          setChecked((prev) => {
            const next = new Set(prev);
            for (let k = lo; k <= hi; k++) {
              const r = navRows[k];
              if (r.kind === "entry") next.add(r.path);
            }
            return next;
          });
        }
      } else {
        toggleCheck(row.path); // Space toggles and becomes the new anchor
        setRangeAnchor(row.path);
      }
    }
  }

  return (
    <div
      onMouseDown={onClose}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.55)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 20,
      }}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={handlePanelKeyDown}
        style={{
          ...dialogPanel("82%", "95%"),
          width: "95%",
          background: "var(--chrome-bg-surface)",
          border: "1px solid var(--chrome-border)",
          borderRadius: 8,
          padding: 16,
          fontFamily: "var(--ui-mono)",
          color: "var(--ui-text-primary)",
        }}
      >
        <div
          style={{
            flexShrink: 0,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 8,
          }}
        >
          <div
            style={{
              fontSize: 12,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              display: "flex",
              gap: 2,
              alignItems: "center",
            }}
          >
            <span
              onClick={() => navigateTo(root || "/")}
              style={{
                cursor: segments.length === 0 ? "default" : "pointer",
                color: segments.length === 0 ? "var(--ui-text-primary)" : "var(--ui-accent-primary)",
                fontWeight: segments.length === 0 ? 600 : 400,
                fontSize: 12,
              }}
            >
              {rootLabel}
            </span>
            {segments.map((seg, i) => {
              const segPath = joinPath(root || "/", segments.slice(0, i + 1).join("/"));
              const isLast = i === segments.length - 1;
              return (
                <span key={segPath} style={{ display: "flex", alignItems: "center", gap: 2 }}>
                  <span style={{ color: "var(--ui-text-dim)", fontSize: 10 }}>/</span>
                  <span
                    onClick={() => navigateTo(segPath)}
                    style={{
                      cursor: isLast ? "default" : "pointer",
                      color: isLast ? "var(--ui-text-primary)" : "var(--ui-accent-primary)",
                      fontWeight: isLast ? 600 : 400,
                      fontSize: 12,
                    }}
                  >
                    {seg}
                  </span>
                </span>
              );
            })}
          </div>
          <button
            onClick={onClose}
            style={{
              background: "var(--chrome-border)",
              color: "var(--ui-text-primary)",
              border: "none",
              borderRadius: 6,
              padding: "6px 12px",
              cursor: "pointer",
              fontFamily: "var(--ui-mono)",
              fontSize: 12,
              fontWeight: 600,
            }}
          >
            ✕
          </button>
        </div>

        <div style={{ flexShrink: 0, marginBottom: 8, position: "relative" }}>
          <input
            ref={filterInputRef}
            type="text"
            placeholder="Filter files…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{
              width: "100%",
              boxSizing: "border-box",
              padding: "6px 8px",
              background: "var(--ui-control-surface)",
              border: "1px solid var(--chrome-border)",
              borderRadius: 4,
              color: "var(--ui-text-primary)",
              fontFamily: "var(--ui-mono)",
              fontSize: 12,
              outline: "none",
            }}
            onMouseDown={(e) => e.stopPropagation()}
          />
        </div>

        <div
          ref={listRef}
          tabIndex={0}
          role="listbox"
          aria-label="Files and directories"
          onFocus={() => {
            if (highlightIndex === null && navRows.length > 0) setHighlightIndex(0);
          }}
          aria-activedescendant={highlightIndex !== null ? `fbr-${highlightIndex}` : undefined}
          style={{ ...dialogBody(), outline: highlightIndex === null ? undefined : "none" }}
        >
          {navRows.map((row, i) => {
            const isHighlighted = i === highlightIndex;
            if (row.kind === "parent") {
              return (
                <div
                  key={row.path}
                  role="option"
                  id={`fbr-${i}`}
                  aria-selected={false}
                  onClick={() => {
                    navigateTo(row.path);
                  }}
                  ref={isHighlighted ? highlightedRowRef : undefined}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    padding: "6px 8px",
                    cursor: "pointer",
                    borderRadius: 4,
                    color: "var(--ui-accent-primary)",
                    fontSize: 12,
                    background: isHighlighted ? HIGHLIGHT_BG : undefined,
                    outline: isHighlighted ? HIGHLIGHT_OUTLINE : undefined,
                  }}
                  onMouseEnter={(e) => { if (!isHighlighted) e.currentTarget.style.background = "var(--ui-hover-bg)"; }}
                  onMouseLeave={(e) => { e.currentTarget.style.background = isHighlighted ? HIGHLIGHT_BG : "transparent"; }}
                >
                  <span style={{ fontSize: 14, width: 18, textAlign: "center" }}>📁</span>
                  <span>..</span>
                </div>
              );
            }
            const hidden = row.name.startsWith(".");
            const isChecked = checked.has(row.path);
            return (
              <div
                key={row.path}
                role="option"
                id={`fbr-${i}`}
                aria-selected={isChecked}
                ref={isHighlighted ? highlightedRowRef : undefined}
                onClick={() => {
                  if (row.isDir) {
                    navigateTo(row.path);
                  } else {
                    setHighlightIndex(i);
                    toggleCheck(row.path);
                  }
                }}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "6px 8px",
                  borderRadius: 4,
                  opacity: hidden ? 0.5 : 1,
                  cursor: "pointer",
                  fontSize: 12,
                  background: isHighlighted ? HIGHLIGHT_BG : undefined,
                  outline: isHighlighted ? HIGHLIGHT_OUTLINE : undefined,
                }}
                onMouseEnter={(e) => { if (!isHighlighted) e.currentTarget.style.background = "var(--ui-hover-bg)"; }}
                onMouseLeave={(e) => { e.currentTarget.style.background = isHighlighted ? HIGHLIGHT_BG : "transparent"; }}
              >
                <span
                  onClick={(e) => {
                    e.stopPropagation();
                    setHighlightIndex(i);
                    toggleCheck(row.path);
                  }}
                  style={{
                    width: 18,
                    height: 18,
                    flexShrink: 0,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    border: "1px solid var(--chrome-border)",
                    borderRadius: 3,
                    cursor: "pointer",
                    background: isChecked ? "var(--ui-accent-primary)" : "transparent",
                    color: isChecked ? "var(--ui-accent-primary-contrast)" : "transparent",
                    fontSize: 12,
                    fontWeight: 700,
                  }}
                >
                  {isChecked ? "✓" : ""}
                </span>

                <span style={{ fontSize: 14, width: 18, textAlign: "center", flexShrink: 0 }}>
                  {row.isDir ? "📁" : "📄"}
                </span>

                <Tooltip content={row.name} style={{ flex: 1, overflow: "hidden" }}>
                <span
                  style={{
                    minWidth: 0,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    cursor: "pointer",
                    color: row.isDir ? "var(--ui-accent-primary)" : "var(--ui-text-primary)",
                  }}
                >
                  {row.name}
                </span>
                </Tooltip>

                <span
                  style={{
                    flexShrink: 0,
                    fontSize: 10,
                    color: "var(--ui-text-dim)",
                    textAlign: "right",
                    minWidth: 50,
                  }}
                >
                  {row.isDir ? (
                    <span
                      style={{
                        background: "var(--ui-control-surface)",
                        padding: "1px 5px",
                        borderRadius: 3,
                        fontSize: 9,
                      }}
                    >
                      DIR
                    </span>
                  ) : (
                    humanSize(row.size)
                  )}
                </span>
              </div>
            );
          })}
          {loading && (
            <div style={{ padding: "20px 0", textAlign: "center", color: "var(--ui-text-dim)", fontSize: 12 }}>
              Loading…
            </div>
          )}
          {error && !loading && (
            <div
              style={{
                padding: "12px",
                color: "var(--ui-status-error)",
                fontSize: 11,
                textAlign: "center",
              }}
            >
              {error}
              <button
                onClick={() => loadDir(currentPath)}
                style={{
                  display: "block",
                  margin: "8px auto 0",
                  background: "var(--ui-control-surface)",
                  color: "var(--ui-text-secondary)",
                  border: "1px solid var(--chrome-border)",
                  borderRadius: 4,
                  padding: "4px 12px",
                  cursor: "pointer",
                  fontFamily: "var(--ui-mono)",
                  fontSize: 11,
                }}
              >
                Retry
              </button>
            </div>
          )}
          {!loading && !error && visibleEntries.length === 0 && (
            <div style={{ padding: "20px 0", textAlign: "center", color: "var(--ui-text-dim)", fontSize: 12 }}>
              {entries.length === 0 ? "Directory is empty" : "No matching entries"}
            </div>
          )}
        </div>

        <div
          style={{
            flexShrink: 0,
            display: "flex",
            justifyContent: "flex-end",
            gap: 8,
            marginTop: 10,
            paddingTop: 10,
            borderTop: "1px solid var(--chrome-border)",
          }}
        >
          <button
            onClick={onClose}
            style={{
              background: "transparent",
              color: "var(--ui-text-secondary)",
              border: "1px solid var(--chrome-border)",
              borderRadius: 6,
              padding: "6px 16px",
              cursor: "pointer",
              fontFamily: "var(--ui-mono)",
              fontSize: 12,
            }}
          >
            Cancel
          </button>
          <button
            onClick={() => {
              onSelect(Array.from(checked));
              onClose();
            }}
            disabled={checked.size === 0}
            style={{
              background: checked.size > 0 ? "var(--ui-accent-primary)" : "var(--ui-control-surface)",
              color: checked.size > 0 ? "var(--ui-accent-primary-contrast)" : "var(--ui-text-dim)",
              border: "none",
              borderRadius: 6,
              padding: "6px 16px",
              cursor: checked.size > 0 ? "pointer" : "default",
              fontFamily: "var(--ui-mono)",
              fontSize: 12,
              fontWeight: 600,
            }}
          >
            Add selected{checked.size > 0 ? ` (${checked.size})` : ""}
          </button>
        </div>
      </div>
    </div>
  );
}
