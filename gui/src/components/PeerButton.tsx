import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { getPeerState } from "../bridge/commands";
import type { PeerState } from "../types";
import { useHover } from "../hooks/useHover";
import { PeerDialog } from "./PeerDialog";
import { Tooltip } from "./Tooltip";

const POLL_MS = 3000;

/** Toolbar button for working with other sessions; its badge counts tasks that wait for an answer. */
export function PeerButton({ sessionId, onEnsureSession, cellStyle, buttonStyle }: {
  sessionId: string | null;
  onEnsureSession: () => Promise<string | null>;
  cellStyle: CSSProperties;
  buttonStyle: CSSProperties;
}) {
  const [hov, hovH] = useHover();
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<PeerState | null>(null);

  const refresh = useCallback(async (id: string | null) => {
    setState(id ? await getPeerState(id) : null);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const poll = () => {
      if (!sessionId) {
        setState(null);
        return;
      }
      getPeerState(sessionId)
        .then((s) => { if (!cancelled) setState(s ?? null); })
        .catch(() => { if (!cancelled) setState(null); });
    };
    poll();
    const id = setInterval(poll, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [sessionId]);

  const waiting = state?.tasks?.filter((t) => !t.running).length ?? 0;
  const others = Math.max(0, (state?.sessions?.length ?? 0) - 1);
  const tip = waiting
    ? `${waiting} task${waiting === 1 ? "" : "s"} from other sessions waiting for your answer`
    : others
      ? `Connected to ${others} other session${others === 1 ? "" : "s"}`
      : state?.visible
        ? `Visible as ${state.name}`
        : "Work with other shibacode sessions";
  const on = waiting > 0 || others > 0 || !!state?.visible;

  return (
    <>
      <Tooltip content={tip} style={cellStyle}>
        <button
          onClick={() => setOpen(true)}
          aria-label="other sessions"
          {...hovH}
          style={{
            ...buttonStyle,
            background: hov ? "var(--ui-hover-bg)" : "var(--ui-control-surface)",
            color: hov ? "var(--ui-hover-text)" : on ? "var(--ui-text-primary)" : "var(--ui-text-secondary)",
            border: hov
              ? "1px solid var(--ui-hover-bg)"
              : on ? "1px solid var(--ui-accent-selected)" : "1px solid transparent",
          }}
        >
          🔗 Peers{waiting ? ` (${waiting})` : ""}
        </button>
      </Tooltip>
      {open && (
        <PeerDialog
          sessionId={sessionId}
          state={state}
          onEnsureSession={onEnsureSession}
          onRefresh={refresh}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
