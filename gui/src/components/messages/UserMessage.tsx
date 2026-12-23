import { memo } from "react";
import type { ViewMessage } from "../../types";

// `unsent`: the send that echoed this message rejected.
export const UserMessage = memo(function UserMessage({ msg, unsent }: { msg: ViewMessage; unsent?: boolean }) {
  return (
    <div
      className="msg user"
      style={{
        userSelect: "text",
        fontFamily: "var(--ui-mono)",
        fontSize: 13,
        // Mirrors the TUI's light-blue user line.
        color: "var(--ui-role-user)",
        borderLeft: `3px solid ${unsent ? "var(--ui-status-error)" : "var(--ui-role-user)"}`,
        paddingLeft: 8,
        whiteSpace: "pre-wrap",
        wordBreak: "break-word",
        opacity: unsent ? 0.7 : 1,
      }}
    >
      {msg.text}
      {msg.images.map((src, i) => (
        <img
          key={i}
          src={src}
          alt={`attachment ${i + 1}`}
          style={{ display: "block", maxWidth: "100%", marginTop: 8, borderRadius: 4 }}
        />
      ))}
      {unsent && (
        <div style={{ color: "var(--ui-status-error)", fontSize: 11, marginTop: 4 }}>
          not sent — retry (press ↑ to recall)
        </div>
      )}
    </div>
  );
});
