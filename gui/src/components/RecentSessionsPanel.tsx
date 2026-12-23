import { useEffect, useRef, useState } from "react";
import { useDomainStore } from "../stores/domain";
import { useUiStore } from "../stores/ui";
import { SessionInfo } from "../types";
import SessionRow from "./SessionRow";
import appIcon from "../assets/icon.png";

const LOGO_STYLE: React.CSSProperties = {
  width: "20%",
  maxWidth: 200,
  alignSelf: "center",
  margin: "24px 0 12px",
};

const TITLE_STYLE: React.CSSProperties = {
  padding: "10px 8px 6px",
  fontSize: 10,
  color: "var(--ui-text-dim)",
  textTransform: "uppercase",
  letterSpacing: "0.08em",
  borderBottom: "1px solid var(--ui-control-surface)",
};

const HINT_STYLE: React.CSSProperties = {
  padding: "12px 8px 8px 22px",
  fontSize: 11,
  color: "var(--ui-text-dim)",
  fontStyle: "italic",
};

export default function RecentSessionsPanel() {
  const recentSessions = useDomainStore((s) => s.recentSessions);
  const recentSessionsLoading = useDomainStore((s) => s.recentSessionsLoading);
  const searchRecentSessions = useDomainStore((s) => s.searchRecentSessions);
  const openConversation = useUiStore((s) => s.openConversation);

  const [hoveredPath, setHoveredPath] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SessionInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const searchReqRef = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const reqId = ++searchReqRef.current;
    const handle = setTimeout(() => {
      searchRecentSessions(trimmed, 50)
        .then((r) => {
          if (searchReqRef.current === reqId) {
            setResults(r);
            setLoading(false);
          }
        })
        .catch((e) => {
          if (searchReqRef.current === reqId) {
            console.error(e);
            setResults([]);
            setLoading(false);
          }
        });
    }, 1000);
    return () => clearTimeout(handle);
  }, [query, searchRecentSessions]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const isSearching = query.trim().length > 0;

  return (
    <div
      style={{
        flex: 1,
        display: "flex",
        flexDirection: "column",
        background: "var(--chrome-bg-main)",
        fontFamily: "var(--ui-mono)",
        minHeight: 0,
      }}
    >
      <img src={appIcon} alt="ShibaCode" style={LOGO_STYLE} />
      <div style={{ padding: "0 8px 8px" }}>
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setQuery("");
            }
          }}
          style={{
            width: "100%",
            background: "var(--ui-hover-bg)",
            border: "none",
            borderRadius: 4,
            padding: "4px 8px",
            color: "var(--ui-hover-text-contrast)",
            fontSize: 11,
            outline: "none",
            boxSizing: "border-box",
          }}
          placeholder="Search all sessions…"
          aria-label="Search all sessions"
        />
      </div>
      <div style={TITLE_STYLE}>{isSearching ? "Search Results" : "Recent Sessions"}</div>
      <div style={{ flex: 1, overflowY: "auto", overflowX: "hidden", minHeight: 0, minWidth: 0 }}>
        {isSearching ? (
          loading ? (
            <div style={HINT_STYLE}>Searching…</div>
          ) : results.length === 0 ? (
            <div style={HINT_STYLE}>No matching sessions.</div>
          ) : (
            <div role="list" aria-label="Search results" style={{ width: "100%" }}>
              {results.map((session) => {
                const key = `result-${session.path}`;
                return (
                  <SessionRow
                    key={session.path}
                    session={session}
                    isHovered={hoveredPath === key}
                    onHover={() => setHoveredPath(key)}
                    onLeave={() => setHoveredPath(null)}
                    onOpen={() => openConversation(session, session.cwd)}
                  />
                );
              })}
            </div>
          )
        ) : recentSessionsLoading && recentSessions.length === 0 ? (
          <div style={HINT_STYLE}>Loading sessions…</div>
        ) : recentSessions.length === 0 ? (
          <div style={HINT_STYLE}>No recent sessions.</div>
        ) : (
          <div role="list" aria-label="Recent sessions" style={{ width: "100%" }}>
            {recentSessions.map((session) => {
              const key = `recent-${session.path}`;
              return (
                <SessionRow
                  key={session.path}
                  session={session}
                  isHovered={hoveredPath === key}
                  onHover={() => setHoveredPath(key)}
                  onLeave={() => setHoveredPath(null)}
                  onOpen={() => openConversation(session, session.cwd)}
                />
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}