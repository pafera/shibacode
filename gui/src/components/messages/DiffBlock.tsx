import { memo } from "react";

/** Shows a changed file path as a pill. Full diff rendering is deferred. */
export const DiffBlock = memo(function DiffBlock({ path }: { path: string }) {
  return (
    <span
      className="diff-pill"
      style={{
        display: "inline-block",
        padding: "2px 8px",
        background: "var(--ui-success-bg)",
        border: "1px solid var(--ui-status-favorite)",
        borderRadius: 12,
        color: "var(--ui-status-favorite)",
        fontFamily: "var(--ui-mono)",
        fontSize: 12,
        marginTop: 4,
      }}
    >
      {path}
    </span>
  );
});
