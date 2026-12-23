import { deleteSessions, listProjects, listSessionsPaginated } from "../bridge/commands";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Project, SessionInfo } from "../types";
import { useDomainStore } from "../stores/domain";

type FlatItem =
  | { kind: "project"; key: string; project: Project }
  | { kind: "session"; key: string; session: SessionInfo };

const TREE_BUTTON: React.CSSProperties = {
  background: "none",
  border: "none",
  padding: 0,
  font: "inherit",
  color: "inherit",
  cursor: "pointer",
  textAlign: "left",
};

const TOOLBAR_BUTTON: React.CSSProperties = {
  padding: "4px 10px",
  borderRadius: 4,
  fontSize: 11,
  fontFamily: "inherit",
  cursor: "pointer",
  background: "var(--ui-control-surface)",
  color: "var(--ui-text-secondary)",
  border: "1px solid var(--chrome-border)",
};

function fmtDate(unix: number): string {
  const d = new Date(unix * 1000);
  return isNaN(d.getTime()) ? "" : d.toLocaleDateString();
}

/// Expandable projects → sessions tree with checkbox selection, shift+click
/// range select, and a Delete / Select All / Clear toolbar when anything is
/// selected. Delete is confirmed before invoking the backend.
export default function SessionManagementSettings() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [sessionsByCwd, setSessionsByCwd] = useState<Record<string, SessionInfo[]>>({});
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const lastClickedRef = useRef<string | null>(null);

  useEffect(() => {
    listProjects()
      .then((p) => {
        setProjects(p);
        setLoaded(true);
      })
      .catch((e) => {
        setError(String(e));
        setLoaded(true);
      });
  }, []);

  const toggleProject = async (cwd: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(cwd)) next.delete(cwd);
      else next.add(cwd);
      return next;
    });
    if (!sessionsByCwd[cwd]) {
      try {
        const { sessions } = await listSessionsPaginated(cwd, 1000, 0);
        setSessionsByCwd((prev) => ({ ...prev, [cwd]: sessions }));
      } catch (e) {
        setError(String(e));
      }
    }
  };

  // Flat visible order drives shift+click range selection.
  const flatItems = useMemo<FlatItem[]>(() => {
    const out: FlatItem[] = [];
    for (const p of projects) {
      out.push({ kind: "project", key: `p:${p.cwd}`, project: p });
      if (expanded.has(p.cwd)) {
        for (const s of sessionsByCwd[p.cwd] ?? []) {
          out.push({ kind: "session", key: s.path, session: s });
        }
      }
    }
    return out;
  }, [projects, expanded, sessionsByCwd]);

  const sessionKeys = useMemo(
    () => flatItems.filter((i) => i.kind === "session").map((i) => i.key),
    [flatItems],
  );

  const selectRange = (key: string, extend: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      const last = lastClickedRef.current;
      if (extend && last && last !== key) {
        const a = sessionKeys.indexOf(last);
        const b = sessionKeys.indexOf(key);
        if (a !== -1 && b !== -1) {
          for (let i = Math.min(a, b); i <= Math.max(a, b); i++) next.add(sessionKeys[i]);
          return next;
        }
      }
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
    lastClickedRef.current = key;
  };

  const selectAll = () => setSelected(new Set(sessionKeys));
  // Select (or deselect) every session of one project, loading them first if needed.
  const toggleProjectSelection = async (project: Project) => {
    let list = sessionsByCwd[project.cwd];
    if (!list) {
      try {
        const { sessions } = await listSessionsPaginated(project.cwd, 1000, 0);
        setSessionsByCwd((prev) => ({ ...prev, [project.cwd]: sessions }));
        list = sessions;
      } catch (e) {
        setError(String(e));
        return;
      }
    }
    const paths = list.map((s) => s.path);
    setSelected((prev) => {
      const next = new Set(prev);
      const allSelected = paths.every((p) => next.has(p));
      for (const p of paths) {
        if (allSelected) next.delete(p);
        else next.add(p);
      }
      return next;
    });
    lastClickedRef.current = null;
  };
  const clearSelection = () => {
    setSelected(new Set());
    lastClickedRef.current = null;
  };

  const deleteSelected = async () => {
    setConfirming(false);
    try {
      const errors: string[] = await deleteSessions(Array.from(selected));
      const deleted = new Set(selected);
      const affectedCwds = Object.keys(sessionsByCwd);
      setSessionsByCwd((prev) => {
        const next: Record<string, SessionInfo[]> = {};
        for (const [cwd, list] of Object.entries(prev)) {
          next[cwd] = list.filter((s) => !deleted.has(s.path));
        }
        return next;
      });
      // Only recount/filter projects whose sessions were actually loaded —
      // never-expanded projects have no sessionsByCwd entry and must stay as-is.
      setProjects((prev) =>
        prev.flatMap((p) => {
          const list = sessionsByCwd[p.cwd];
          if (!list) return [p];
          const remaining = list.filter((s) => !deleted.has(s.path));
          if (remaining.length === 0) return [];
          return [{ ...p, session_count: remaining.length }];
        }),
      );
      setSelected(new Set());
      lastClickedRef.current = null;
      if (errors.length > 0) setError(errors.join("\n"));
      // Refresh the shared store so the sidebar updates immediately.
      const domain = useDomainStore.getState();
      domain.loadProjects().catch(console.error);
      for (const cwd of affectedCwds) {
        if (useDomainStore.getState().sessionsByCwd[cwd]) domain.loadSessions(cwd).catch(console.error);
      }
    } catch (e) {
      setError(String(e));
    }
  };

  if (!loaded && !error) {
    return <div style={{ fontSize: 11, color: "var(--ui-text-muted)" }}>Loading sessions…</div>;
  }

  return (
    <div>
      {error && (
        <div
          role="alert"
          style={{
            fontSize: 11,
            color: "var(--ui-danger, #c66)",
            whiteSpace: "pre-wrap",
            marginBottom: 6,
          }}
        >
          {error}
        </div>
      )}
      <div
        role="tree"
        aria-label="Sessions by project"
        style={{
          border: "1px solid var(--chrome-border)",
          borderRadius: 4,
          maxHeight: 300,
          overflowY: "auto",
          background: "var(--ui-hover-bg)",
        }}
      >
        {flatItems.length === 0 && (
          <div style={{ padding: 8, fontSize: 11, color: "var(--ui-text-muted)" }}>No sessions found.</div>
        )}
        {flatItems.map((item) =>
          item.kind === "project" ? (
            <div key={item.key} role="treeitem" aria-expanded={expanded.has(item.project.cwd)}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "4px 8px",
                  borderBottom: "1px solid var(--chrome-border)",
                }}
              >
                <button
                  style={TREE_BUTTON}
                  aria-label={expanded.has(item.project.cwd) ? `Collapse ${item.project.name}` : `Expand ${item.project.name}`}
                  onClick={() => toggleProject(item.project.cwd)}
                >
                  {expanded.has(item.project.cwd) ? "▾" : "▸"}
                </button>
                <input
                  type="checkbox"
                  checked={(sessionsByCwd[item.project.cwd] ?? []).length > 0 &&
                    (sessionsByCwd[item.project.cwd] ?? []).every((s) => selected.has(s.path))}
                  onChange={() => toggleProjectSelection(item.project)}
                  aria-label={`Select all sessions for ${item.project.name}`}
                />
                <button
                  style={TREE_BUTTON}
                  onClick={() => toggleProject(item.project.cwd)}
                >
                  <span style={{ fontSize: 11, fontWeight: 600, color: "var(--ui-hover-text-contrast)" }}>
                    {item.project.name}
                  </span>
                </button>
                <span style={{ fontSize: 10, color: "var(--ui-text-muted)" }}>
                  {item.project.session_count}
                </span>
              </div>
            </div>
          ) : (
            <div
              key={item.key}
              role="treeitem"
              aria-selected={selected.has(item.key)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                padding: "3px 8px 3px 24px",
                fontSize: 11,
                color: "var(--ui-text-secondary)",
                background: selected.has(item.key) ? "var(--ui-accent-bg, var(--ui-hover-bg))" : "transparent",
              }}
            >
              <input
                type="checkbox"
                checked={selected.has(item.key)}
                onClick={(e) => selectRange(item.key, e.shiftKey)}
                onChange={() => {}}
                aria-label={`Select session ${item.session.first_user_preview ?? item.session.id}`}
              />
              <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {item.session.first_user_preview ?? item.session.id}
              </span>
              <span style={{ fontSize: 10, color: "var(--ui-text-muted)", flexShrink: 0 }}>
                {fmtDate(item.session.updated_unix)} · {item.session.messages_count} msgs
              </span>
            </div>
          ),
        )}
      </div>
      {selected.size > 0 && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            marginTop: 6,
            padding: "6px 8px",
            border: "1px solid var(--chrome-border)",
            borderRadius: 4,
          }}
        >
          <span style={{ fontSize: 11, color: "var(--ui-text-muted)", marginRight: "auto" }}>
            {selected.size} selected
          </span>
          {confirming ? (
            <>
              <span style={{ fontSize: 11, color: "var(--ui-text-secondary)" }}>
                Delete {selected.size} session{selected.size === 1 ? "" : "s"}?
              </span>
              <button style={{ ...TOOLBAR_BUTTON, color: "var(--ui-danger, #c66)" }} onClick={deleteSelected}>
                Confirm
              </button>
              <button style={TOOLBAR_BUTTON} onClick={() => setConfirming(false)}>
                Cancel
              </button>
            </>
          ) : (
            <>
              <button style={{ ...TOOLBAR_BUTTON, color: "var(--ui-danger, #c66)" }} onClick={() => setConfirming(true)}>
                Delete
              </button>
              <button style={TOOLBAR_BUTTON} onClick={selectAll}>
                Select All
              </button>
              <button style={TOOLBAR_BUTTON} onClick={clearSelection}>
                Clear selection
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
