import { SessionInfo } from "../types";
import { readableTextColor } from "../theme/uiTheme";
import { Tooltip } from "./Tooltip";

const ITEM_HOVER_BG = "var(--ui-hover-bg)";
const ITEM_HOVER_FG = "var(--ui-hover-text)";

interface SessionRowProps {
  session: SessionInfo;
  isHovered: boolean;
  onHover(): void;
  onLeave(): void;
  onOpen(): void;
  accentColor?: string;
}

// One session entry: marker, wrapped preview, turn count. Shared by the project tree and search results.
export default function SessionRow({ session, isHovered, onHover, onLeave, onOpen, accentColor }: SessionRowProps) {
  const preview = session.first_user_preview ?? session.id;
  return (
    <div
      role="listitem"
      style={{
        display: "flex",
        alignItems: "flex-start",
        // WKWebView workaround: overlay scrollbars paint over content with no gutter,
        // so right padding is widened to scrollbar width to clear the turn-count badge.
        padding: "4px 18px 4px 19px",
        cursor: "pointer",
        background: isHovered ? ITEM_HOVER_BG : undefined,
        gap: 5,
        overflow: "hidden",
        borderLeft: `3px solid ${isHovered && accentColor ? accentColor : "transparent"}`,
        boxSizing: "border-box",
      }}
      onMouseEnter={onHover}
      onMouseLeave={onLeave}
      onClick={onOpen}
      tabIndex={0}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(); } }}
      aria-label={`Open session: ${preview}`}
    >
      <span
        style={{
          background: isHovered && accentColor ? accentColor : "transparent",
          color: isHovered && accentColor ? readableTextColor(accentColor) : "var(--ui-text-dim)",
          borderRadius: 2,
          padding: "0 3px",
          fontSize: 9,
          flexShrink: 0,
          lineHeight: "1.35",
        }}
      >
        ›
      </span>
      <div style={{ flex: 1, minWidth: 0, overflow: "hidden" }}>
        <Tooltip content={preview} style={{ width: "100%", overflow: "hidden" }}>
        <p
          style={{
            margin: 0,
            width: "100%",
            overflow: "hidden",
            overflowWrap: "anywhere",
            maxHeight: "4.05em",
            lineHeight: "1.35",
            fontSize: 11,
            color: isHovered ? ITEM_HOVER_FG : "var(--ui-text-primary)",
          }}
        >
          {preview}
        </p>
        </Tooltip>
        <Tooltip content={session.cwd} style={{ width: "100%", overflow: "hidden" }}>
        <p
          style={{
            margin: 0,
            marginTop: 1,
            width: "100%",
            fontSize: 9,
            color: isHovered ? ITEM_HOVER_FG : "var(--ui-role-assistant)",
            overflow: "hidden",
            whiteSpace: "nowrap",
            textOverflow: "ellipsis",
            lineHeight: "1.35",
          }}
        >
          {session.cwd}
        </p>
        </Tooltip>
      </div>
      <span
        style={{
          background: accentColor ?? "var(--ui-role-assistant)",
          color: accentColor ? readableTextColor(accentColor) : "var(--ui-role-assistant-contrast)",
          borderRadius: 3,
          padding: "0 4px",
          fontSize: 9,
          fontWeight: 600,
          flexShrink: 0,
          lineHeight: "1.35",
          overflow: "hidden",
        }}
      >
        {session.turns_count}t
      </span>
    </div>
  );
}
