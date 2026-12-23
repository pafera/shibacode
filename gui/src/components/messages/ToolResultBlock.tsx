import { memo, useState } from "react";
import type { ViewMessage } from "../../types";
import { firstLines } from "../../lib/preview";
import { useHover } from "../../hooks/useHover";
import { useFindHit } from "../../lib/findContext";

export const ToolResultBlock = memo(function ToolResultBlock({ msg }: { msg: ViewMessage }) {
  const isError = msg.text.startsWith("Error") || msg.text.startsWith("error:");
  const [expanded, setExpanded] = useState(false);
  const [hovered, hoverHandlers] = useHover();
  // Show first lines inline; only long output collapses behind "show more".
  const { preview, truncated } = firstLines(msg.text, 2);
  const hit = useFindHit(msg.text);
  const shown = expanded || hit ? msg.text : preview;
  return (
    <div style={{ marginBottom: 4, fontSize: 12 }}>
      <span style={{ color: "var(--ui-text-dim)" }}>tool result {isError ? "(error)" : ""}</span>
      <pre
        style={{
          margin: "4px 0 0 0",
          padding: "8px",
          background: "var(--chrome-bg-deep)",
          border: isError ? "1px solid var(--ui-status-error)" : "none",
          borderRadius: 4,
          color: isError ? "var(--ui-status-error)" : "var(--ui-status-favorite)",
          fontSize: 12,
          overflowX: "auto",
          whiteSpace: "pre-wrap",
          userSelect: "text",
        }}
      >
        {shown}
      </pre>
      {truncated && (
        <button
          onClick={() => setExpanded((e) => !e)}
          {...hoverHandlers}
          style={{
            marginTop: 2,
            background: hovered ? "var(--ui-hover-bg)" : "var(--ui-control-surface)",
            border: hovered ? "1px solid var(--ui-hover-bg)" : "1px solid var(--chrome-border)",
            borderRadius: "999px",
            color: hovered ? "var(--ui-hover-text)" : "var(--ui-accent-primary)",
            cursor: "pointer",
            fontSize: 11,
            padding: "2px 8px",
          }}
        >
          {expanded || hit ? "show less" : "show more"}
        </button>
      )}
    </div>
  );
});
