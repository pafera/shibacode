import { memo } from "react";
import { Tooltip } from "./Tooltip";
import type { QueuedPrompt } from "./conversation/useConversationState";

// Strip of prompts waiting for the running turn, shown above the composer.
// Each row is removable — turn N's answer often makes prompt N+2 pointless.
export const PromptQueue = memo(function PromptQueue({
  queue,
  onRemove,
  onClear,
}: {
  queue: QueuedPrompt[];
  onRemove: (id: string) => void;
  onClear: () => void;
}) {
  if (queue.length === 0) return null;
  return (
    <div
      aria-label="queued prompts"
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 2,
        margin: "0 0 4px",
        padding: "4px 6px",
        border: "1px dashed var(--chrome-border)",
        borderRadius: 6,
        background: "var(--chrome-bg-surface)",
        fontFamily: "var(--ui-mono)",
        fontSize: 11,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          color: "var(--ui-control-surface)",
        }}
      >
        <span>
          queued: {queue.length} — {queue.length === 1 ? "runs" : "run in order"} when the current
          turn finishes
        </span>
        <Tooltip content="Clear the queue">
        <button
          type="button"
          onClick={onClear}
          style={{
            background: "transparent",
            border: "none",
            color: "var(--ui-control-surface)",
            cursor: "pointer",
            fontFamily: "var(--ui-mono)",
            fontSize: 11,
          }}
        >
          clear all
        </button>
        </Tooltip>
      </div>
      {queue.map((p, i) => (
        <div
          key={p.id}
          style={{ display: "flex", alignItems: "baseline", gap: 6, color: "var(--ui-text)" }}
        >
          <span style={{ color: "var(--ui-control-surface)" }}>{i + 1}.</span>
          <Tooltip content={p.text} style={{ flex: 1, minWidth: 0, overflow: "hidden" }}>
          <span
            style={{
              minWidth: 0,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {p.text}
          </span>
          </Tooltip>
          {p.image && (
            <Tooltip content="has an attached image">
              <span aria-label="has an attached image">🖼</span>
            </Tooltip>
          )}
          <Tooltip content="Remove from queue">
          <button
            type="button"
            onClick={() => onRemove(p.id)}
            aria-label={`remove queued prompt ${i + 1}`}
            style={{
              background: "transparent",
              border: "none",
              color: "var(--ui-control-surface)",
              cursor: "pointer",
              fontFamily: "var(--ui-mono)",
              fontSize: 11,
              padding: "0 2px",
            }}
          >
            ✕
          </button>
          </Tooltip>
        </div>
      ))}
    </div>
  );
});
