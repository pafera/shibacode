import { memo, useState } from "react";
import { useFindHit } from "../../lib/findContext";

export const ThinkingBlock = memo(function ThinkingBlock({ text, autoExpand }: { text: string; autoExpand?: boolean }) {
  const [open, setOpen] = useState(autoExpand ?? false);
  const hit = useFindHit(text);
  return (
    <details
      className="thinking"
      style={{
        marginBottom: 8,
        // Overlay the parent's orange gutter with the thinking color for this block's span.
        marginLeft: -11,
        borderLeft: "3px solid var(--ui-role-thinking)",
        paddingLeft: 8,
      }}
      open={open || hit}
      onToggle={(e) => { if (!hit) setOpen((e.target as HTMLDetailsElement).open); }}
    >
      <summary style={{ color: "var(--ui-role-thinking)", cursor: "pointer", fontSize: 12 }}>thinking</summary>
      <pre
        style={{
          margin: "4px 0 0 0",
          padding: "8px",
          background: "var(--chrome-bg-deep)",
          border: "1px solid var(--chrome-border)",
          borderRadius: 4,
          color: "var(--ui-role-thinking)",
          fontSize: 12,
          whiteSpace: "pre-wrap",
          userSelect: "text",
        }}
      >
        {text}
      </pre>
    </details>
  );
});
