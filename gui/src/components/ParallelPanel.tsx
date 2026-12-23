import { useEffect, useState } from "react";
import { applyParallelSetting, getParallelSettings } from "../bridge/commands";
import type { CommandOutcome } from "../types";
import { DialogButton } from "./DialogButton";
import { dialogBody, dialogPanel } from "./dialogChrome";
import { useEscapeClose } from "../hooks/useEscapeClose";
import { useFocusTrap } from "../hooks/useFocusTrap";

export function ParallelPanel({ sessionId, cwd, onApplied, onClose }: {
  sessionId: string | null;
  cwd: string;
  onApplied: (o: CommandOutcome) => void;
  onClose: () => void;
}) {
  useEscapeClose(true, onClose);
  const containerRef = useFocusTrap(true);
  const [subagents, setSubagents] = useState(1);
  const [subagentsSource, setSubagentsSource] = useState("built-in default");
  const [goals, setGoals] = useState(1);
  const [goalsSource, setGoalsSource] = useState("built-in default");
  const [tools, setTools] = useState(1);
  const [toolsSource, setToolsSource] = useState("built-in default");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Caps are coupled (raising subagents raises the tools floor), so re-read all from the resolver.
  async function refresh() {
    const s = await getParallelSettings(cwd);
    setSubagents(s.subagents);
    setSubagentsSource(s.subagents_source);
    setGoals(s.goals);
    setGoalsSource(s.goals_source);
    setTools(s.tools);
    setToolsSource(s.tools_source);
  }

  useEffect(() => {
    let cancelled = false;
    refresh().catch((e) => {
      if (!cancelled) setError(String(e));
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cwd]);

  async function applySetting(key: "subagents" | "goals" | "tools", raw: string) {
    const trimmed = raw.trim();
    if (trimmed === "") return;
    const n = parseInt(trimmed, 10);
    if (Number.isNaN(n) || n < 1 || n > 64) {
      setError(`${key} must be between 1 and 64`);
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const outcome = await applyParallelSetting(sessionId ?? "", cwd, key, n);
      onApplied(outcome);
      await refresh();
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-label="Parallel settings"
      onMouseDown={onClose}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.55)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 20,
      }}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          ...dialogPanel("85%", "95%"),
          width: "95%",
          background: "var(--chrome-bg-surface)",
          border: "1px solid var(--chrome-border)",
          borderRadius: 8,
          padding: 16,
          fontFamily: "var(--ui-mono)",
          color: "var(--ui-text-primary)",
        }}
      >
        <div style={{ flexShrink: 0, display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
          <span style={{ fontSize: 14, fontWeight: 600 }}>Parallel settings</span>
          <DialogButton onClick={onClose} bg="var(--ui-control-surface)" style={{ padding: "4px 10px", fontWeight: 600 }}>✕</DialogButton>
        </div>

        <div style={{ ...dialogBody() }}>

        <label style={lbl}>
          Max parallel subagents{" "}
          <span style={{ color: "var(--ui-text-dim)" }}>({subagentsSource})</span>
        </label>
        <div style={{ display: "flex", gap: 6, marginBottom: 12 }}>
          <input
            type="number"
            min={1}
            max={64}
            value={subagents}
            onChange={(e) => setSubagents(Number(e.target.value))}
            onBlur={(e) => applySetting("subagents", e.target.value)}
            style={input}
          />
        </div>

        <label style={lbl}>
          Max parallel goals{" "}
          <span style={{ color: "var(--ui-text-dim)" }}>({goalsSource})</span>
        </label>
        <div style={{ display: "flex", gap: 6, marginBottom: 4 }}>
          <input
            type="number"
            min={1}
            max={64}
            value={goals}
            onChange={(e) => setGoals(Number(e.target.value))}
            onBlur={(e) => applySetting("goals", e.target.value)}
            style={input}
          />
        </div>
        <div style={{ fontSize: 10, color: "var(--ui-text-dim)", marginBottom: 12 }}>
          Caps concurrent run_goal tasks.
        </div>

        <label style={lbl}>
          Max parallel tools{" "}
          <span style={{ color: "var(--ui-text-dim)" }}>({toolsSource})</span>
        </label>
        <div style={{ display: "flex", gap: 6, marginBottom: 12 }}>
          <input
            type="number"
            min={1}
            max={64}
            value={tools}
            onChange={(e) => setTools(Number(e.target.value))}
            onBlur={(e) => applySetting("tools", e.target.value)}
            style={input}
          />
        </div>
        {toolsSource === "raised for subagents" && (
          <div style={{ fontSize: 10, color: "var(--ui-text-dim)", marginBottom: 12 }}>
            Each running subagent holds a tool permit for its whole run, so this is
            held at 3× max parallel subagents. Your saved value takes effect again
            when subagents drops.
          </div>
        )}

        {loading && (
          <div style={{ fontSize: 11, color: "var(--ui-text-dim)", marginBottom: 8 }}>
            saving…
          </div>
        )}

        {error && (
          <div style={{ fontSize: 11, color: "var(--ui-status-error)", marginBottom: 8, whiteSpace: "pre-wrap" }}>
            {error}
          </div>
        )}
        </div>
      </div>
    </div>
  );
}

const lbl: React.CSSProperties = { fontSize: 11, color: "var(--ui-text-secondary)", marginBottom: 4, display: "block" };
const input: React.CSSProperties = {
  flex: 1,
  background: "var(--chrome-bg-deep)",
  color: "var(--ui-text-primary)",
  border: "1px solid var(--chrome-border)",
  borderRadius: 6,
  padding: "6px 8px",
  fontFamily: "var(--ui-mono)",
  fontSize: 12,
  outline: "none",
};
