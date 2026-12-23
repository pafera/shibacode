import { useEffect, useState } from "react";
import { readErrorLog } from "../bridge/commands";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { DialogButton } from "./DialogButton";
import { dialogBody, dialogPanel } from "./dialogChrome";
import { useEscapeClose } from "../hooks/useEscapeClose";

export function ErrorsModal({
  sessionId,
  onClose,
}: {
  sessionId: string | null;
  onClose: () => void;
}) {
  const containerRef = useFocusTrap(true);

  const [log, setLog] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  function fetchErrors() {
    if (!sessionId) return;
    setLoading(true);
    setError(null);
    readErrorLog(sessionId)
      .then((result) => setLog(result))
      .catch((e) => setError(String(e)))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    fetchErrors();
  }, [sessionId]);

  // No Enter handler: `data-autofocus` focuses Close, browser activates it on Enter.
  useEscapeClose(true, onClose);

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-label="Session errors"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1000,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "rgba(0, 0, 0, 0.6)",
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        style={{
          ...dialogPanel("80%"),
          width: "95%",
          padding: "20px 24px",
          background: "var(--chrome-bg-surface)",
          border: "1px solid var(--ui-control-surface)",
          borderRadius: 6,
          color: "var(--ui-text-secondary)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            flexShrink: 0,
            fontSize: 13,
            fontWeight: "bold",
            color: "var(--ui-accent-selected)",
            marginBottom: 12,
          }}
        >
          Session errors
        </div>

        {error && (
          <div
            style={{
              flexShrink: 0,
              fontSize: 11,
              color: "var(--ui-status-error)",
              marginBottom: 8,
            }}
          >
            {error}
          </div>
        )}

        <div style={{ ...dialogBody({ marginBottom: 12 }) }}>
          {sessionId === null ? (
            <div
              style={{
                fontSize: 12,
                fontFamily: "var(--ui-mono)",
                color: "var(--ui-text-muted)",
              }}
            >
              No active session
            </div>
          ) : loading ? (
            <div
              style={{
                fontSize: 12,
                fontFamily: "var(--ui-mono)",
                color: "var(--ui-text-muted)",
              }}
            >
              Loading…
            </div>
          ) : log === "" ? (
            <div
              style={{
                fontSize: 12,
                fontFamily: "var(--ui-mono)",
                color: "var(--ui-text-muted)",
              }}
            >
              No errors
            </div>
          ) : (
            <div
              style={{
                whiteSpace: "pre-wrap",
                fontSize: 12,
                fontFamily: "var(--ui-mono)",
                color: "var(--ui-text-secondary)",
              }}
            >
              {log}
            </div>
          )}
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", flexShrink: 0 }}>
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
