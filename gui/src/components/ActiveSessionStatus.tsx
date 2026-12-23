import { useEffect, useState } from "react";
import { tabStatusRegistry, formatTabStatus } from "../lib/tabStatus";

// Refresh cadence for the status line. The registry mutates outside React
// state (like tabSnapshotRegistry), so the row polls it rather than subscribing.
const REFRESH_MS = 1000;

/**
 * The live status line under a session row: last model/subagent output plus
 * task counts. Isolated in its own component so the once-a-second poll
 * re-renders only this line, not the whole row or sidebar.
 */
export default function ActiveSessionStatus({ tabId }: { tabId: string }) {
  const [text, setText] = useState(() => formatTabStatus(tabStatusRegistry.get(tabId)?.() ?? null));

  useEffect(() => {
    const read = () => setText(formatTabStatus(tabStatusRegistry.get(tabId)?.() ?? null));
    read();
    const interval = setInterval(read, REFRESH_MS);
    return () => clearInterval(interval);
  }, [tabId]);

  if (!text) return null;

  return (
    <span
      style={{
        fontSize: 9,
        color: "var(--ui-status-info)",
        display: "block",
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
      }}
      title={text}
      aria-label={`Status: ${text}`}
    >
      {text}
    </span>
  );
}
