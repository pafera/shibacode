import { useEffect, useState } from "react";
import { listBranches, switchBranch } from "../bridge/commands";
import type { BranchDto, CommandOutcome } from "../types";
import { DialogButton } from "./DialogButton";
import { dialogBody, dialogPanel } from "./dialogChrome";
import { Tooltip } from "./Tooltip";
import { useEscapeClose } from "../hooks/useEscapeClose";
import { useFocusTrap } from "../hooks/useFocusTrap";

export function BranchPanel({ sessionId, path, busy, onSwitched, onClose }: {
  sessionId: string | null;
  path: string;
  busy: boolean;
  onSwitched: (o: CommandOutcome) => void;
  onClose: () => void;
}) {
  useEscapeClose(true, onClose);
  const containerRef = useFocusTrap(true);
  const [branches, setBranches] = useState<BranchDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    listBranches(path)
      .then((bs) => {
        if (cancelled) return;
        setBranches(bs);
        setError(null);
      })
      .catch((e) => !cancelled && setError(String(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => { cancelled = true; };
  }, [path]);

  // Switch requires a live session (sessionId set) and no turn in flight (busy).
  const canSwitch = !!sessionId && !busy;

  async function switchTo(b: BranchDto) {
    if (b.is_active || !canSwitch) return;
    try {
      const outcome = await switchBranch(sessionId ?? "", b.tip_id);
      onSwitched(outcome);
      onClose();
    } catch (e) {
      setError(String(e));
    }
  }

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-label="Conversation branches"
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
          ...dialogPanel("80%"),
          width: "95%",
          background: "var(--chrome-bg-surface)",
          border: "1px solid var(--chrome-border)",
          borderRadius: 8,
          padding: 16,
          fontFamily: "var(--ui-mono)",
          color: "var(--ui-text-primary)",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10, flexShrink: 0 }}>
          <span style={{ fontSize: 14, fontWeight: 600 }}>Conversation branches</span>
          <DialogButton onClick={onClose} bg="var(--ui-control-surface)" style={{ padding: "4px 10px", fontWeight: 600 }}>✕</DialogButton>
        </div>

        <div style={{ fontSize: 11, color: "var(--ui-text-dim)", marginBottom: 8, flexShrink: 0 }}>
          {!sessionId
            ? "send a message first to make this session live, then switch branches"
            : busy
              ? "a turn is running — switching is available once it finishes"
              : "pick an alternate timeline to make it the active branch"}
        </div>

        {error && (
          <div style={{ fontSize: 11, color: "var(--ui-status-error)", marginBottom: 8, whiteSpace: "pre-wrap", flexShrink: 0 }}>{error}</div>
        )}

        <div style={{ ...dialogBody({ border: "1px solid var(--chrome-border)", borderRadius: 6 }) }}>
          {loading && <div style={{ padding: 10, color: "var(--ui-text-dim)", fontSize: 12 }}>loading…</div>}
          {!loading && branches.length === 0 && (
            <div style={{ padding: 10, color: "var(--ui-text-dim)", fontSize: 12 }}>no branches</div>
          )}
          {branches.map((b) => {
            const disabled = b.is_active || !canSwitch;
            const title = b.is_active
              ? "active branch"
              : !sessionId
                ? "send a message to start the session"
                : busy
                  ? "wait for the current turn"
                  : "switch to this branch";
            return (
              <Tooltip content={title} style={{ display: "block" }}>
              <div
                key={b.tip_id}
                onClick={() => switchTo(b)}
                style={{
                  display: "block",
                  padding: "8px 10px",
                  cursor: disabled ? "default" : "pointer",
                  fontSize: 12,
                  borderBottom: "1px solid var(--chrome-border)",
                  background: b.is_active ? "var(--chrome-border)" : "transparent",
                  opacity: !b.is_active && !canSwitch ? 0.5 : 1,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
                  <span style={{ color: b.is_active ? "var(--ui-status-favorite)" : "var(--ui-accent-primary)" }}>
                    {b.is_active ? "● " : "○ "}
                    {b.branch_id}
                    <span style={{ color: "var(--ui-text-dim)" }}> · {b.tip_id.slice(0, 8)}</span>
                  </span>
                  <span style={{ color: "var(--ui-text-dim)" }}>{b.message_count} msg</span>
                </div>
                {b.preview && (
                  <div style={{ color: "var(--ui-text-secondary)", marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {b.preview}
                  </div>
                )}
              </div>
              </Tooltip>
            );
          })}
        </div>
      </div>
    </div>
  );
}
