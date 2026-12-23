import { useEffect, useMemo, useRef, useState } from "react";
import { useShallow } from "zustand/shallow";
import { useDomainStore } from "../stores/domain";
import { useUiStore } from "../stores/ui";
import { useThemeStore } from "../stores/theme";
import { resolveUiThemeColors } from "../theme/uiTheme";
import { Project, SessionInfo, Tab } from "../types";
import { projectNameForCwd } from "../lib/overview";
import { baseName, pathRoot, pathSegments } from "../lib/path";
import { Pill } from "./Pill";
import { Tooltip } from "./Tooltip";
import SessionRow from "./SessionRow";
import ActiveSessionRow from "./ActiveSessionRow";
import TerminalLeafRow from "./TerminalLeafRow";

const ITEM_HOVER_BG = "var(--ui-hover-bg)";
const ITEM_HOVER_FG = "var(--ui-hover-text)";

const HINT_STYLE: React.CSSProperties = { padding: "12px 8px 8px 22px", fontSize: 11, color: "var(--ui-text-dim)", fontStyle: "italic" };

// Active Sessions nesting: one header per project, its sessions beneath it, and
// a terminal indented under the session it was opened from.
const GROUP_HEADER_STYLE: React.CSSProperties = { padding: "6px 8px 2px", fontSize: 10, fontWeight: 600, color: "var(--ui-text-dim)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" };
const SESSION_INDENT = 8;
const SESSION_TERMINAL_INDENT = 26;
const PROJECT_TERMINAL_INDENT = 14;

/** A project cwd's labels, outermost first, with a drive (`C:`) kept as the
 *  outermost one so two projects differing only by drive still disambiguate. */
function projectLabels(cwd: string): string[] {
  const drive = pathRoot(cwd).replace(/[\\/]+$/, "");
  const segs = pathSegments(cwd);
  return drive && drive !== "/" ? [drive, ...segs] : segs;
}

function useSidebarPalette() {
  const appearance = useThemeStore((s) => s.appearance);
  const colors = resolveUiThemeColors(appearance);
  return {
    header: colors.role_user,
    project: colors.role_assistant,
    session: colors.role_thinking,
    action: colors.accent_primary,
    search: colors.role_user,
    settings: colors.role_system,
    showMore: colors.role_thinking,
  };
}

interface SidebarProps {
  width?: number;
}

export default function Sidebar({ width = 220 }: SidebarProps) {
  const { projects, sessionsByCwd, sessionTotalCounts, loadProjects, loadSessions, loadMoreSessions, searchSessions } = useDomainStore(
    useShallow((s) => ({
      projects: s.projects,
      sessionsByCwd: s.sessionsByCwd,
      sessionTotalCounts: s.sessionTotalCounts,
      loadProjects: s.loadProjects,
      loadSessions: s.loadSessions,
      loadMoreSessions: s.loadMoreSessions,
      searchSessions: s.searchSessions,
    })),
  );
  const { tabs, activeTabId, overviewActive, openConversation, openNewConversation, openNewProject, setActive, closeTab, toggleOverview } = useUiStore(
    useShallow((s) => ({
      tabs: s.tabs,
      activeTabId: s.activeTabId,
      overviewActive: s.overviewActive,
      openConversation: s.openConversation,
      openNewConversation: s.openNewConversation,
      openNewProject: s.openNewProject,
      setActive: s.setActive,
      closeTab: s.closeTab,
      toggleOverview: s.toggleOverview,
    })),
  );

  const [expandedCwds, setExpandedCwds] = useState<Set<string>>(new Set());
  const [lastExpandedCwd, setLastExpandedCwd] = useState<string | null>(null);
  const [hoveredItem, setHoveredItem] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<SessionInfo[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const searchReqRef = useRef(0);

  const palette = useSidebarPalette();

  useEffect(() => {
    loadProjects().catch(console.error);
  }, [loadProjects]);

  // Search target: active tab's project, else last project expanded in the sidebar.
  const currentCwd = useMemo(
    () => tabs.find((t) => t.id === activeTabId)?.cwd ?? null,
    [tabs, activeTabId],
  );
  const searchCwd = currentCwd ?? lastExpandedCwd;
  const currentProjectName = useMemo(() => {
    if (!searchCwd) return "";
    return projects.find((p) => p.cwd === searchCwd)?.name ?? baseName(searchCwd);
  }, [projects, searchCwd]);

  // Active Sessions is grouped by project — two sessions in the same project
  // share one header instead of each rendering as its own project. A terminal
  // hangs under the conversation it was opened from; one opened from a project
  // row (or whose session has since closed) hangs under the project itself.
  const activeGroups = useMemo(() => {
    interface Entry { tab: Tab; topic: string; terminals: Tab[] }
    interface Group { cwd: string; name: string; sessions: Entry[]; terminals: Tab[] }
    const groups = new Map<string, Group>();
    const groupFor = (cwd: string): Group => {
      let group = groups.get(cwd);
      if (!group) {
        group = { cwd, name: projectNameForCwd(cwd, projects), sessions: [], terminals: [] };
        groups.set(cwd, group);
      }
      return group;
    };
    const byTabId = new Map<string, Entry>();
    for (const tab of tabs) {
      if (tab.kind !== "conversation") continue;
      const topic = tab.sessionPath ? tab.title : baseName(tab.cwd);
      const entry: Entry = { tab, topic, terminals: [] };
      byTabId.set(tab.id, entry);
      groupFor(tab.cwd).sessions.push(entry);
    }
    for (const tab of tabs) {
      if (tab.kind !== "terminal") continue;
      const parent = tab.parentTabId ? byTabId.get(tab.parentTabId) : undefined;
      (parent ?? groupFor(tab.cwd)).terminals.push(tab);
    }
    return [...groups.values()];
  }, [tabs, projects]);

  const renderTerminalLeaf = (tab: Tab, indent: number) => {
    const key = `aterm-${tab.id}`;
    return (
      <div key={tab.id} style={{ paddingLeft: indent }}>
        <TerminalLeafRow
          tabId={tab.id}
          cwd={tab.cwd}
          isActive={tab.id === activeTabId}
          isHovered={hoveredItem === key}
          onHover={() => setHoveredItem(key)}
          onLeave={() => setHoveredItem(null)}
          onActivate={() => setActive(tab.id)}
        />
      </div>
    );
  };

  const query = search.trim();
  const isSearching = query.length > 0;

  // Debounced search; incrementing request id discards out-of-order responses.
  useEffect(() => {
    if (!query || !searchCwd) {
      setResults([]);
      setSearchLoading(false);
      return;
    }
    setSearchLoading(true);
    const reqId = ++searchReqRef.current;
    const handle = setTimeout(() => {
      searchSessions(searchCwd, query)
        .then((r) => {
          if (searchReqRef.current === reqId) {
            setResults(r);
            setSearchLoading(false);
          }
        })
        .catch((e) => {
          if (searchReqRef.current === reqId) {
            console.error(e);
            setResults([]);
            setSearchLoading(false);
          }
        });
    }, 1000);
    return () => clearTimeout(handle);
  }, [query, searchCwd, searchSessions]);

  const toggleExpand = (cwd: string) => {
    const willExpand = !expandedCwds.has(cwd);
    setExpandedCwds((prev) => {
      const next = new Set(prev);
      if (willExpand) {
        next.add(cwd);
      } else {
        next.delete(cwd);
      }
      return next;
    });
    if (willExpand) {
      loadSessions(cwd).catch(console.error);
      setLastExpandedCwd(cwd);
    } else {
      // Collapsing: if this was the search target, fall back to another open one.
      setLastExpandedCwd((last) => {
        if (last !== cwd) return last;
        const remaining = new Set(expandedCwds);
        remaining.delete(cwd);
        return Array.from(remaining).pop() ?? null;
      });
    }
  };

  const handleSessionClick = (session: SessionInfo, projectCwd: string) => {
    openConversation(session, projectCwd);
  };

  const handleNewChatClick = (e: React.MouseEvent, project: Project) => {
    e.stopPropagation();
    openNewConversation(project.cwd);
  };

  const clearSearch = () => {
    setSearch("");
    setSearching(false);
  };

  return (
    <div
      style={{
        width,
        flexShrink: 0,
        height: "100%",
        display: "flex",
        flexDirection: "column",
        background: "var(--chrome-bg-surface)",
        borderRight: "1px solid var(--ui-control-surface)",
        overflow: "hidden",
        // Named faces, not the bare generic: WebKitGTK can resolve `monospace`
        // to a face with zero ascent/descent, which collapses every inline box
        // in here (see lib/fonts.ts).
        fontFamily: "var(--ui-mono)",
      }}
      role="navigation"
      aria-label="Projects and sessions"
    >
      <div>
        <div style={{ height: 3, background: palette.header }} />
        <div
          style={{
            padding: "4px 8px 2px",
            fontSize: 11,
            fontWeight: 600,
            color: "var(--ui-text-secondary)",
          }}
        >
          {isSearching ? "Search" : "Projects"}
        </div>
      </div>

      {tabs.length > 0 && (
        <div style={{ padding: "4px 8px", borderBottom: "1px solid var(--ui-control-surface)" }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              padding: "3px 6px",
              borderRadius: 4,
              cursor: "pointer",
              background:
                overviewActive
                  ? "var(--ui-hover-bg)"
                  : hoveredItem === "overview"
                    ? ITEM_HOVER_BG
                    : undefined,
              color: hoveredItem === "overview" ? ITEM_HOVER_FG : "var(--ui-text-secondary)",
              fontSize: 12,
            }}
            onMouseEnter={() => setHoveredItem("overview")}
            onMouseLeave={() => setHoveredItem(null)}
            onClick={() => toggleOverview()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleOverview(); } }}
            aria-pressed={overviewActive}
            aria-label="Tab overview"
          >
            <span style={{ color: "var(--ui-text-muted)", fontSize: 12, width: 14, textAlign: "center", flexShrink: 0 }} aria-hidden="true">▦</span>
            <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              Overview
            </span>
            <Pill bg={palette.action} size="md">{tabs.length}</Pill>
          </div>
        </div>
      )}

      {activeGroups.length > 0 && (
        <section
          style={{ borderBottom: "1px solid var(--ui-control-surface)" }}
          aria-label="Active sessions"
        >
          <div
            style={{
              padding: "4px 8px 2px",
              fontSize: 11,
              fontWeight: 600,
              color: "var(--ui-text-secondary)",
            }}
          >
            Active Sessions
          </div>
          <div role="list" aria-label="Active sessions">
            {activeGroups.map((group) => (
              <div key={group.cwd}>
                <div style={GROUP_HEADER_STYLE} title={group.cwd}>
                  {group.name}
                </div>
                {group.sessions.map(({ tab, topic, terminals }) => {
                  const rowKey = `asess-${tab.id}`;
                  return (
                    <div key={tab.id}>
                      <div style={{ paddingLeft: SESSION_INDENT }}>
                        <ActiveSessionRow
                          tabId={tab.id}
                          projectName={group.name}
                          topic={topic}
                          cwd={tab.cwd}
                          isActive={tab.id === activeTabId}
                          isHovered={hoveredItem === rowKey}
                          onHover={() => setHoveredItem(rowKey)}
                          onLeave={() => setHoveredItem(null)}
                          onActivate={() => setActive(tab.id)}
                          onClose={() => closeTab(tab.id)}
                        />
                      </div>
                      {terminals.map((t) => renderTerminalLeaf(t, SESSION_TERMINAL_INDENT))}
                    </div>
                  );
                })}
                {group.terminals.map((t) => renderTerminalLeaf(t, PROJECT_TERMINAL_INDENT))}
              </div>
            ))}
          </div>
        </section>
      )}

      <div style={{ padding: "2px 8px", borderBottom: "1px solid var(--ui-control-surface)" }}>
        {searching ? (
          <input
            autoFocus
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                clearSearch();
              }
            }}
            onBlur={() => { if (!search) setSearching(false); }}
            style={{
              width: "100%",
              background: "var(--ui-hover-bg)",
              border: "none",
              borderRadius: 4,
              padding: "3px 8px",
              color: "var(--ui-hover-text-contrast)",
              fontSize: 11,
              outline: "none",
              boxSizing: "border-box",
            }}
            placeholder="Search sessions…"
            aria-label="Search sessions in the current project"
          />
        ) : (
          <Pill bg={palette.search} size="md">
            <span
              style={{ cursor: "pointer" }}
              onClick={() => setSearching(true)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => { if (e.key === "/" || e.key === "Enter") setSearching(true); }}
              aria-label="Search sessions in the current project"
            >
              / search sessions…
            </span>
          </Pill>
        )}
      </div>

      {/* Scrollable body: search results when querying, else the project tree */}
      <div style={{ flex: 1, overflowY: "auto", minHeight: 0 }}>
        {isSearching ? (
          !searchCwd ? (
            <div style={HINT_STYLE}>Open or expand a project to search its sessions.</div>
          ) : (
            <>
              <div style={{ padding: "6px 8px 4px 8px", fontSize: 10, color: "var(--ui-text-dim)" }}>
                Results in {currentProjectName}
              </div>
              {searchLoading ? (
                <div style={HINT_STYLE}>Searching…</div>
              ) : results.length === 0 ? (
                <div style={HINT_STYLE}>No matching sessions.</div>
              ) : (
                <div role="list" aria-label={`Search results in ${currentProjectName}`}>
                  {results.map((session) => {
                    const sessKey = `result-${session.path}`;
                    return (
                      <SessionRow
                        key={session.path}
                        session={session}
                        isHovered={hoveredItem === sessKey}
                        onHover={() => setHoveredItem(sessKey)}
                        onLeave={() => setHoveredItem(null)}
                        onOpen={() => openConversation(session, searchCwd)}
                      />
                    );
                  })}
                </div>
              )}
            </>
          )
        ) : (
          <>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                padding: "3px 8px 3px 5px",
                cursor: "pointer",
                borderLeft: `3px solid ${hoveredItem === "new-project" ? palette.action : "transparent"}`,
                gap: 4,
              }}
              onMouseEnter={() => setHoveredItem("new-project")}
              onMouseLeave={() => setHoveredItem(null)}
              onClick={() => { openNewProject().catch(console.error); }}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openNewProject().catch(console.error); } }}
              aria-label="New project"
            >
              {/* ASCII "+", not U+FF0B: fullwidth forms are absent from the
                  Linux monospace faces (fc-list :charset=ff0b is empty), so the
                  glyph drew as nothing and left a hole in the icon column. The
                  23px slot matches the project row's md ▾ pill (2×8px padding
                  + the glyph) so both labels start on the same x. */}
              <span style={{ color: "var(--ui-text-muted)", fontSize: 12, width: 23, textAlign: "center", flexShrink: 0 }} aria-hidden="true">+</span>
              <span style={{
                flex: 1,
                fontSize: 12,
                color: hoveredItem === "new-project" ? ITEM_HOVER_FG : "var(--ui-text-secondary)",
              }}>
                New project
              </span>
            </div>
            {projects.map((project) => {
              const isExpanded = expandedCwds.has(project.cwd);
              const sessions = sessionsByCwd[project.cwd] ?? [];
              const projKey = `proj-${project.cwd}`;
              const isProjHovered = hoveredItem === projKey;
              // The parent directory disambiguates two projects sharing a basename;
              // it sits under the name, and the tooltip carries the full path.
              const cwdParts = projectLabels(project.cwd);
              const parentDir = cwdParts.length > 1 ? cwdParts[cwdParts.length - 2] : "";

              return (
                <div key={project.cwd}>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      padding: "3px 8px 3px 5px",
                      cursor: "pointer",
                      background: isProjHovered ? ITEM_HOVER_BG : undefined,
                      gap: 4,
                      borderLeft: `3px solid ${isProjHovered ? palette.project : "transparent"}`,
                    }}
                    onMouseEnter={() => setHoveredItem(projKey)}
                    onMouseLeave={() => setHoveredItem(null)}
                    onClick={() => toggleExpand(project.cwd)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleExpand(project.cwd); } }}
                    aria-expanded={isExpanded}
                    aria-label={`Project: ${project.name}`}
                  >
                    {isExpanded ? (
                      <Pill bg={palette.project} size="md">▾</Pill>
                    ) : (
                      <span style={{ color: "var(--ui-text-muted)", fontSize: 10, width: 14, textAlign: "center", flexShrink: 0 }}>▸</span>
                    )}
                    <Tooltip
                      content={project.cwd}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        overflow: "hidden",
                        flexDirection: "column",
                        alignItems: "stretch",
                        justifyContent: "center",
                      }}
                    >
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        fontSize: 12,
                        lineHeight: 1.3,
                        color: isProjHovered ? ITEM_HOVER_FG : "var(--ui-text-secondary)",
                      }}
                    >
                      {project.name}
                    </span>
                    {parentDir && (
                      <span
                        style={{
                          minWidth: 0,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          fontSize: 10,
                          lineHeight: 1.2,
                          color: "var(--ui-text-dim)",
                        }}
                      >
                        {parentDir}
                      </span>
                    )}
                    </Tooltip>
                    <Pill bg={palette.project} size="md">{project.session_count}</Pill>
                    <Pill bg={palette.action} size="md">
                      <Tooltip content="New chat">
                      <span
                        onClick={(e) => handleNewChatClick(e, project)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            e.stopPropagation();
                            openNewConversation(project.cwd);
                          }
                        }}
                        aria-label={`New chat for ${project.name}`}
                        style={{ cursor: "pointer", fontSize: 12 }}
                      >
                        +
                      </span>
                      </Tooltip>
                    </Pill>
                  </div>

                  {isExpanded && (
                    <div role="list" aria-label={`Sessions for ${project.name}`}>
                      {sessions.length === 0 ? (
                        <div style={{ padding: "3px 8px 3px 24px", fontSize: 11, color: "var(--ui-text-dim)", fontStyle: "italic" }}>
                          no sessions
                        </div>
                      ) : (
                        sessions.map((session) => {
                          const sessKey = `sess-${session.path}`;
                          return (
                            <SessionRow
                              key={session.path}
                              session={session}
                              isHovered={hoveredItem === sessKey}
                              onHover={() => setHoveredItem(sessKey)}
                              onLeave={() => setHoveredItem(null)}
                              onOpen={() => handleSessionClick(session, project.cwd)}
                              accentColor={palette.project}
                            />
                          );
                        })
                      )}
                      {(() => {
                        const total = sessionTotalCounts[project.cwd];
                        const shown = sessions.length;
                        if (total === undefined || shown >= total) return null;
                        const remaining = total - shown;
                        const label = remaining > 10 ? 10 : remaining;
                        return (
                          <Pill bg={palette.showMore} size="md">
                            <span
                              style={{ cursor: "pointer" }}
                              onClick={() => loadMoreSessions(project.cwd)}
                              role="button"
                              tabIndex={0}
                              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); loadMoreSessions(project.cwd); } }}
                              aria-label={`Show ${label} more sessions for ${project.name}`}
                            >
                              Show {label} more…
                            </span>
                          </Pill>
                        );
                      })()}
                    </div>
                  )}
                </div>
              );
            })}
            {projects.length === 0 && (
              <div style={{ padding: "12px 8px", fontSize: 11, color: "var(--ui-text-dim)" }}>
                No projects found.
              </div>
            )}
          </>
        )}

        <div
          style={{
            borderTop: `2px solid ${palette.settings}`,
          }}
        />
        <div
          style={{
            padding: "2px 8px",
            display: "flex",
            justifyContent: "center",
          }}
        >
          <Pill bg={palette.settings} size="md">
            <button
              type="button"
              onClick={() => useUiStore.getState().openSettings(currentCwd ?? undefined)}
              style={{ background: "none", border: "none", padding: 0, color: "inherit", cursor: "pointer", fontFamily: "var(--ui-mono)", fontSize: 11, display: "flex", alignItems: "center", gap: 4 }}
              aria-label="Open settings"
            >
            ⚙ Settings
            </button>
          </Pill>
        </div>
      </div>
    </div>
  );
}
