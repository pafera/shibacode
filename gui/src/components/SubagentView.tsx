import { useEffect, useState } from "react";
import type { SubagentItem } from "../hooks/useAgentStream";
import { windowRate, type SubagentRow } from "../lib/subagentPanel";
import { formatStatusLine } from "./SubagentsPanel";
import { AssistantMessage } from "./messages/AssistantMessage";
import { ToolCallBlock } from "./messages/ToolCallBlock";
import { ToolResultBlock } from "./messages/ToolResultBlock";
import { UserMessage } from "./messages/UserMessage";

/** One subagent's own transcript, rendered in the conversation area from a panel
 *  card click. Reuses the main transcript's message components, so a worker's
 *  task, prose, tool calls and errors read the way the agent's do. */
export function SubagentView({
  row,
  items,
  onClose,
}: {
  row: SubagentRow;
  items: SubagentItem[];
  onClose: () => void;
}) {
  const running = row.status === "running";
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [running]);

  const out = running ? windowRate(row.outSamples, now) : 0;
  const rsn = running ? windowRate(row.rsnSamples, now) : 0;
  const status = formatStatusLine(row, out, rsn, now);

  return (
    <div
      role="region"
      aria-label={`Subagent ${row.id} transcript`}
      style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "baseline",
          flexWrap: "wrap",
          gap: 8,
          padding: "4px 8px",
          border: "1px solid var(--ui-accent-primary)",
          borderRadius: 4,
          background: "var(--chrome-bg-surface)",
          fontFamily: "var(--ui-mono)",
          fontSize: 11,
        }}
      >
        <button
          aria-label="Back to conversation"
          onClick={onClose}
          style={{
            background: "var(--ui-control-surface)",
            color: "var(--ui-text-primary)",
            border: "none",
            borderRadius: 4,
            padding: "2px 8px",
            cursor: "pointer",
            fontFamily: "inherit",
            fontSize: "inherit",
          }}
        >
          ← back
        </button>
        <span style={{ color: "var(--ui-role-assistant)", fontWeight: 600 }}>⋮ subagent #{row.id}</span>
        <span style={{ color: "var(--ui-text-muted)" }}>{row.model}</span>
        <span style={{ color: "var(--ui-text-dim)" }}>{status}</span>
      </div>

      {row.task && (
        <UserMessage
          msg={{ role: "user", text: row.task, reasoning: null, tool_calls: [], tool_call_id: null, images: [] }}
        />
      )}

      {items.length === 0 && (
        <div
          style={{
            color: "var(--ui-text-dim)",
            fontStyle: "italic",
            fontSize: 12,
            fontFamily: "var(--ui-mono)",
          }}
        >
          (waiting for subagent output…)
        </div>
      )}

      {items.map((it, i) => {
        if (it.kind === "message") {
          return (
            <AssistantMessage
              key={i}
              streaming={running && i === items.length - 1}
              msg={{
                role: "assistant",
                text: it.text,
                reasoning: it.reasoning,
                tool_calls: [],
                tool_call_id: null,
                images: [],
              }}
            />
          );
        }
        if (it.kind === "tool_call") {
          return <ToolCallBlock key={i} call={{ id: `sub-${i}`, name: it.name, arguments: it.arguments }} />;
        }
        if (it.kind === "tool_result") {
          // An edit's diff already rides its call block, as in the main transcript.
          if (it.name === "edit_file") return null;
          return (
            <ToolResultBlock
              key={i}
              msg={{
                role: "tool",
                text: it.ok ? it.output : `Error: ${it.output}`,
                reasoning: null,
                tool_calls: [],
                tool_call_id: null,
                images: [],
              }}
            />
          );
        }
        return (
          <div
            key={i}
            style={{
              fontFamily: "var(--ui-mono)",
              fontSize: 12,
              color: "var(--ui-status-error)",
              background: "var(--ui-danger-bg)",
              border: "1px solid var(--ui-status-error)",
              borderRadius: 4,
              padding: "6px 10px",
              whiteSpace: "pre-wrap",
              overflowWrap: "anywhere",
            }}
          >
            {it.message}
          </div>
        );
      })}
    </div>
  );
}
