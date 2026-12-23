import { useEffect, useState } from "react";
import { Tooltip } from "./Tooltip";
import { ptyStatus } from "../bridge/commands";
import { terminalLeafLabel, terminalPtyRegistry } from "../lib/terminalStatus";
import type { PtyStatus } from "../types";

// Poll cadence. A terminal's foreground job only changes when a human types a
// command, so this is about how fast the label settles, not throughput.
const REFRESH_MS = 1500;

interface TerminalLeafRowProps {
  tabId: string;
  /** The cwd the shell was spawned in; the label until the first status reply. */
  cwd: string;
  isActive: boolean;
  isHovered: boolean;
  onHover(): void;
  onLeave(): void;
  onActivate(): void;
}

/**
 * One terminal tab, hung under the session it was opened from. The label is the
 * command currently running in it, or its current directory when the shell is
 * idle — polled in its own component so the once-a-second re-render never
 * reaches the sidebar.
 */
export default function TerminalLeafRow({
  tabId,
  cwd,
  isActive,
  isHovered,
  onHover,
  onLeave,
  onActivate,
}: TerminalLeafRowProps) {
  const [status, setStatus] = useState<PtyStatus | null>(null);

  useEffect(() => {
    let cancelled = false;
    const read = () => {
      const id = terminalPtyRegistry.get(tabId)?.();
      if (id === null || id === undefined) return;
      ptyStatus(id)
        .then((next) => {
          if (!cancelled) setStatus(next);
        })
        // A pty that closed between poll and reply is not worth surfacing:
        // the tab disappears on its own once the pane unmounts.
        .catch(() => {});
    };
    read();
    const interval = setInterval(read, REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [tabId]);

  const label = terminalLeafLabel(status, cwd);

  return (
    <div
      role="button"
      tabIndex={0}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 5,
        padding: "3px 5px",
        borderRadius: 3,
        cursor: "pointer",
        background: isHovered ? "var(--ui-hover-bg)" : undefined,
      }}
      onMouseEnter={onHover}
      onMouseLeave={onLeave}
      onClick={onActivate}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onActivate();
        }
      }}
      aria-label={`Activate terminal: ${label}`}
      aria-current={isActive ? "true" : undefined}
    >
      <span
        style={{
          color: "var(--ui-text-muted)",
          fontSize: 10,
          width: 14,
          textAlign: "center",
          flexShrink: 0,
        }}
        aria-hidden="true"
      >
        ›_
      </span>
      <Tooltip content={status?.cwd ?? cwd} style={{ flex: 1, minWidth: 0, overflow: "hidden" }}>
        <span
          style={{
            display: "block",
            fontSize: 11,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            color: isHovered ? "var(--ui-hover-text)" : "var(--ui-text-dim)",
          }}
        >
          {label}
        </span>
      </Tooltip>
    </div>
  );
}
