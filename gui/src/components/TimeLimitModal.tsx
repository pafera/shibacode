import { useEffect, useRef } from "react";
import TimeLimitSettings, { TimeLimitSettingsHandle } from "./TimeLimitSettings";
import type { CommandOutcome } from "../types";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { DialogButton } from "./DialogButton";
import { dialogBody, dialogPanel } from "./dialogChrome";
import { useEscapeClose } from "../hooks/useEscapeClose";

export function TimeLimitModal({
  cwd,
  sessionId,
  onOutcome,
  onClose,
}: {
  cwd: string;
  sessionId: string | null;
  onOutcome?: (o: CommandOutcome) => void;
  onClose: () => void;
}) {
  const containerRef = useFocusTrap(true);
  const settingsRef = useRef<TimeLimitSettingsHandle>(null);

  // Enter is deliberately not bound here: `data-autofocus` puts focus on the
  // Close button, and the browser activates a focused button on Enter.
  useEscapeClose(true, onClose);

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-label="Time limit settings"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1000,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "rgba(0, 0, 0, 0.6)",
      }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        style={{
          ...dialogPanel("85%", "95%"),
          background: "var(--chrome-bg-surface)",
          border: "1px solid var(--ui-control-surface)",
          borderRadius: 6,
          padding: "20px 24px",
          width: "90%",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ flexShrink: 0, fontSize: 13, fontWeight: "bold", color: "var(--ui-accent-selected)", marginBottom: 12 }}>
          Time limits
        </div>

        <div style={{ ...dialogBody() }}>
          <TimeLimitSettings ref={settingsRef} cwd={cwd} sessionId={sessionId} onOutcome={onOutcome} />
        </div>

        <div style={{ flexShrink: 0, display: "flex", justifyContent: "flex-end", marginTop: 12, gap: 6 }}>
          <DialogButton
            onClick={() => settingsRef.current?.apply()}
            bg="var(--ui-status-favorite)"
          >
            Apply
          </DialogButton>
          <DialogButton
            autoFocus
            onClick={onClose}
            bg="var(--ui-control-surface)"
          >
            Close
          </DialogButton>
        </div>
      </div>
    </div>
  );
}
