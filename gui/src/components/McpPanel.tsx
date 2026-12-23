import { useEffect, useState } from "react";
import {
  addMcpServer,
  listMcpServers,
  queryMcpStatus,
  removeMcpServer,
  setMcpEnabled,
} from "../bridge/commands";
import type { McpServerDto, CommandOutcome } from "../types";
import { DialogButton } from "./DialogButton";
import { dialogBody, dialogPanel } from "./dialogChrome";
import { Tooltip } from "./Tooltip";
import { useEscapeClose } from "../hooks/useEscapeClose";
import { useFocusTrap } from "../hooks/useFocusTrap";

// One arg per line; trim and drop blanks.
export function parseArgs(text: string): string[] {
  return text.split("\n").map((l) => l.trim()).filter((l) => l.length > 0);
}

// One KEY=VALUE per line, split on first '='; lines without '=' or empty key ignored.
export function parseEnv(text: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const i = line.indexOf("=");
    if (i <= 0) continue;
    const key = line.slice(0, i).trim();
    if (!key) continue;
    env[key] = line.slice(i + 1).trim();
  }
  return env;
}

export function McpPanel({ sessionId, busy, mcpStatus, onToggled, onClose }: {
  sessionId: string | null;
  busy: boolean;
  mcpStatus: Record<string, boolean>;
  onToggled: (o: CommandOutcome) => void;
  onClose: () => void;
}) {
  useEscapeClose(true, onClose);
  const containerRef = useFocusTrap(true);
  const [servers, setServers] = useState<McpServerDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Name of the server mid-mutation (toggle/remove), to block double-clicks.
  const [pending, setPending] = useState<string | null>(null);
  // Name of the server awaiting a remove confirmation, if any.
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  // Add-server form state.
  const [addName, setAddName] = useState("");
  const [addCommand, setAddCommand] = useState("");
  const [addArgs, setAddArgs] = useState("");
  const [addEnv, setAddEnv] = useState("");

  function loadServers() {
    return listMcpServers()
      .then((s) => { setServers(s); setError(null); })
      .catch((e) => setError(String(e)));
  }

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    listMcpServers()
      .then((s) => { if (!cancelled) { setServers(s); setError(null); } })
      .catch((e) => !cancelled && setError(String(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => { cancelled = true; };
  }, []);

  // Fresh status arrives via the agent stream into `mcpStatus`; no session → unknown.
  useEffect(() => {
    if (sessionId) queryMcpStatus(sessionId).catch(() => {});
  }, [sessionId]);

  // Mutations change the live tool set, so disable while a turn runs; config persists regardless of session.
  const canMutate = !busy;

  async function toggle(s: McpServerDto) {
    if (!canMutate || pending) return;
    const next = !s.enabled;
    setPending(s.name);
    try {
      const outcome = await setMcpEnabled(sessionId ?? "", s.name, next);
      // Optimistic; live `connected` status follows via the mcp_status event.
      setServers((prev) => prev.map((p) => (p.name === s.name ? { ...p, enabled: next } : p)));
      onToggled(outcome);
    } catch (e) {
      setError(String(e));
    } finally {
      setPending(null);
    }
  }

  async function remove(name: string) {
    if (!canMutate || pending) return;
    setPending(name);
    try {
      const outcome = await removeMcpServer(sessionId ?? "", name);
      setServers((prev) => prev.filter((p) => p.name !== name));
      onToggled(outcome);
    } catch (e) {
      setError(String(e));
    } finally {
      setPending(null);
      setConfirmRemove(null);
    }
  }

  const canAdd = canMutate && addName.trim().length > 0 && addCommand.trim().length > 0 && !pending;

  async function add() {
    if (!canAdd) return;
    setPending("add");
    try {
      const outcome = await addMcpServer(addName.trim(), addCommand.trim(), parseArgs(addArgs), parseEnv(addEnv));
      await loadServers();
      setAddName(""); setAddCommand(""); setAddArgs(""); setAddEnv("");
      onToggled(outcome);
    } catch (e) {
      setError(String(e));
    } finally {
      setPending(null);
    }
  }

  // Live connection status if session + server appear in the snapshot, else persisted enabled flag.
  function statusLabel(s: McpServerDto): { text: string; color: string } {
    if (sessionId && s.name in mcpStatus) {
      return mcpStatus[s.name]
        ? { text: "● connected", color: "var(--ui-status-favorite)" }
        : { text: s.enabled ? "○ disconnected" : "○ off", color: "var(--ui-text-dim)" };
    }
    return s.enabled ? { text: "● on", color: "var(--ui-status-favorite)" } : { text: "○ off", color: "var(--ui-text-dim)" };
  }

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-label="MCP servers"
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
          ...dialogPanel("80%", "95%"),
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
          <span style={{ fontSize: 14, fontWeight: 600 }}>MCP servers</span>
          <DialogButton onClick={onClose} bg="var(--ui-control-surface)" style={{ padding: "4px 10px", fontWeight: 600 }}>✕</DialogButton>
        </div>

        <div style={{ flexShrink: 0, fontSize: 11, color: "var(--ui-text-dim)", marginBottom: 8 }}>
          {busy
            ? "a turn is running — changes are available once it finishes"
            : !sessionId
              ? "changes are saved now and apply on your next message"
              : "toggle, add, or remove servers — dots show live connection status"}
        </div>

        {error && (
          <div style={{ flexShrink: 0, fontSize: 11, color: "var(--ui-status-error)", marginBottom: 8, whiteSpace: "pre-wrap" }}>{error}</div>
        )}

        <div style={{ ...dialogBody({ border: "1px solid var(--chrome-border)", borderRadius: 6 }) }}>
          {loading && <div style={{ padding: 10, color: "var(--ui-text-dim)", fontSize: 12 }}>loading…</div>}
          {!loading && servers.length === 0 && (
            <div style={{ padding: 10, color: "var(--ui-text-dim)", fontSize: 12 }}>
              no MCP server presets available — add one below
            </div>
          )}
          {servers.map((s) => {
            const status = statusLabel(s);
            const title = busy
              ? "wait for the current turn"
              : s.enabled
                ? "click to disable"
                : "click to enable";
            return (
              <div
                key={s.name}
                style={{
                  padding: "8px 10px",
                  fontSize: 12,
                  borderBottom: "1px solid var(--chrome-border)",
                  opacity: canMutate ? 1 : 0.5,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center" }}>
                  <Tooltip content={title} style={{ flex: 1 }}>
                    <span
                      onClick={() => toggle(s)}
                      style={{ color: "var(--ui-text-primary)", cursor: canMutate ? "pointer" : "default" }}
                    >
                      {s.name}
                      {s.is_known && <span style={{ fontSize: 10, color: "var(--ui-text-dim)", marginLeft: 6, background: "var(--chrome-border)", borderRadius: 4, padding: "1px 5px" }}>known</span>}
                    </span>
                  </Tooltip>
                  <span style={{ color: status.color }}>{status.text}</span>
                  {!s.is_known && (confirmRemove === s.name ? (
                    <span style={{ display: "flex", gap: 4 }}>
                      <DialogButton
                        onClick={(e) => { e.stopPropagation(); remove(s.name); }}
                        title="confirm remove"
                        bg="var(--ui-danger-bg)"
                        style={{ padding: "4px 10px" }}
                      >
                        remove?
                      </DialogButton>
                      <DialogButton
                        onClick={(e) => { e.stopPropagation(); setConfirmRemove(null); }}
                        title="cancel"
                        ariaLabel="cancel"
                        bg="var(--ui-control-surface)"
                        style={{ padding: "4px 10px" }}
                      >
                        ✕
                      </DialogButton>
                    </span>
                  ) : (
                    <Tooltip content="remove server">
                      <button
                        onClick={(e) => { e.stopPropagation(); if (canMutate) setConfirmRemove(s.name); }}
                        disabled={!canMutate}
                        aria-label="remove server"
                        style={{ background: "transparent", border: "none", color: "var(--ui-text-dim)", cursor: canMutate ? "pointer" : "default", fontSize: 13 }}
                      >
                        🗑
                      </button>
                    </Tooltip>
                  ))}
                </div>
                <div
                  onClick={() => toggle(s)}
                  style={{ color: "var(--ui-text-dim)", marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", cursor: canMutate ? "pointer" : "default" }}
                >
                  {s.command}
                </div>
                {Object.entries(s.env ?? {}).some(([, v]) => v.startsWith("secret://")) && (
                  <div style={{ marginTop: 4, display: "flex", flexWrap: "wrap", gap: 4 }}>
                    {Object.entries(s.env ?? {})
                      .filter(([, v]) => v.startsWith("secret://"))
                      .map(([k, v]) => (
                        <Tooltip
                          key={k}
                          content={`env ${k} is a vault reference resolved at spawn — the value never reaches the GUI`}
                        >
                          <span
                            style={{
                              fontSize: 10, color: "var(--ui-status-favorite)",
                              background: "var(--chrome-bg-deep)", border: "1px solid var(--chrome-border)",
                              borderRadius: 4, padding: "1px 6px", whiteSpace: "nowrap",
                            }}
                          >
                            {k} = {v}
                          </span>
                        </Tooltip>
                      ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div style={{ flexShrink: 0, marginTop: 12, borderTop: "1px solid var(--chrome-border)", paddingTop: 10 }}>
          <div style={{ fontSize: 11, color: "var(--ui-text-dim)", marginBottom: 6 }}>add a server</div>
          <div style={{ display: "flex", gap: 6, marginBottom: 6 }}>
            <input
              aria-label="name"
              placeholder="name"
              value={addName}
              onChange={(e) => setAddName(e.target.value)}
              style={input(140)}
            />
            <input
              aria-label="command"
              placeholder="command (e.g. npx)"
              value={addCommand}
              onChange={(e) => setAddCommand(e.target.value)}
              style={input(0)}
            />
          </div>
          <textarea
            aria-label="args"
            placeholder="args — one per line"
            value={addArgs}
            onChange={(e) => setAddArgs(e.target.value)}
            rows={2}
            style={{ ...input(0), width: "100%", resize: "vertical", marginBottom: 6 }}
          />
          <textarea
            aria-label="env"
            placeholder="env — KEY=VALUE per line"
            value={addEnv}
            onChange={(e) => setAddEnv(e.target.value)}
            rows={2}
            style={{ ...input(0), width: "100%", resize: "vertical", marginBottom: 6 }}
          />
          <DialogButton
            onClick={add}
            disabled={!canAdd}
            bg="var(--ui-accent-primary)"
          >
            add server
          </DialogButton>
        </div>
      </div>
    </div>
  );
}

function input(width: number): React.CSSProperties {
  return {
    background: "var(--chrome-bg-deep)",
    color: "var(--ui-text-primary)",
    border: "1px solid var(--chrome-border)",
    borderRadius: 6,
    padding: "6px 8px",
    fontFamily: "var(--ui-mono)",
    fontSize: 12,
    flex: width === 0 ? 1 : undefined,
    width: width === 0 ? undefined : width,
    boxSizing: "border-box",
  };
}
