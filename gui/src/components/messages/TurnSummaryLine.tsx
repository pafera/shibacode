import { memo } from "react";

/**
 * The receipt a finished turn leaves in the transcript: how long it ran, what
 * it cost in tokens, and what that priced at. Mirrors the TUI's
 * `render_turn_summary` (same wording, same order, same dim weight) so a
 * transcript reads the same in either frontend. The text arrives
 * pre-formatted by `formatTurnSummary`.
 */
export const TurnSummaryLine = memo(function TurnSummaryLine({ text }: { text: string }) {
  return (
    <div
      className="turn-summary"
      style={{
        fontFamily: "var(--ui-mono)",
        fontSize: 11,
        color: "var(--ui-text-dim)",
        padding: "2px 10px",
        margin: "4px 0",
        display: "flex",
        gap: 8,
        alignItems: "baseline",
      }}
    >
      <span style={{ color: "var(--ui-role-system)" }}>⋮ turn</span>
      <span>{text}</span>
    </div>
  );
});
