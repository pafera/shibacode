import { memo, useEffect, useRef, useState } from "react";
import type { ViewToolCall } from "../../types";
import { toolColorVar } from "../../theme/uiTheme";
import { EditDiffTable, parseEditArgs } from "./EditDiffTable";
import { ToolArgsTable } from "./ToolArgsTable";

export const ToolCallBlock = memo(function ToolCallBlock({ call, editLineStarts, progress }: { call: ViewToolCall; editLineStarts?: number[]; progress?: string }) {
  const [open, setOpen] = useState(false);
  const progressRef = useRef<HTMLPreElement>(null);
  const progressScrolledUpRef = useRef(false);
  // Each tool gets its own hue (mirrors the TUI's per-tool LCARS colors).
  const toolColor = toolColorVar(call.name);
  // edit_file calls render as a graphical diff table; only fall back to the
  // generic view if the arguments don't actually parse as an edit.
  const isEdit = call.name === "edit_file" && parseEditArgs(call.arguments) !== null;

  function handleProgressScroll() {
    const el = progressRef.current;
    if (!el) return;
    progressScrolledUpRef.current = el.scrollHeight - el.scrollTop - el.clientHeight > 32;
  }

  // No dep array: fires after every render (each streamed progress line) to keep
  // the newest line visible. The <pre> is capped at 240px, so past that the
  // conversation's ResizeObserver sees no growth and stops re-pinning the pane —
  // without this, long runs (the test tool, builds) freeze on their first lines.
  useEffect(() => {
    if (progressScrolledUpRef.current) return;
    const el = progressRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  });

  return (
    <div
      className="tool-call"
      style={{
        margin: "4px 0",
        fontFamily: "var(--ui-mono)",
        fontSize: 12,
        borderLeft: `3px solid ${toolColor}`,
        paddingLeft: 8,
      }}
    >
      <button
        onClick={() => setOpen((o) => !o)}
        style={{
          background: "var(--chrome-bg-surface)",
          color: toolColor,
          border: "none",
          borderRadius: 4,
          padding: "2px 8px",
          cursor: "pointer",
          fontFamily: "inherit",
          fontSize: "inherit",
        }}
      >
        {call.name}
      </button>
      {isEdit ? (
        <EditDiffTable arguments={call.arguments} editLineStarts={editLineStarts} />
      ) : (
        <ToolArgsTable argsJson={call.arguments} open={open} />
      )}
      {progress && !isEdit && (
        <pre
          ref={progressRef}
          onScroll={handleProgressScroll}
          style={{
            margin: "4px 0 0 0",
            padding: "8px",
            background: "var(--chrome-bg-deep)",
            border: "1px solid var(--chrome-border)",
            borderRadius: 4,
            fontSize: 12,
            fontFamily: "var(--ui-mono)",
            whiteSpace: "pre-wrap",
            wordBreak: "break-word",
            color: "var(--ui-status-favorite)",
            overflowX: "auto",
            userSelect: "text",
            maxHeight: 240,
            overflowY: "auto",
            // Keeps browser scroll anchoring from fighting the programmatic scrollTop.
            overflowAnchor: "none",
          }}
        >
          {progress}
        </pre>
      )}
    </div>
  );
});
