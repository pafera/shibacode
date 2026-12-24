import { memo } from "react";
import type { ReportTable as ReportTableData } from "../../types";
import { ReportTable } from "./ReportTable";

const COLORS: Record<string, { fg: string; border: string; bg: string }> = {
  info: { fg: "var(--ui-role-system)", border: "var(--chrome-border)", bg: "var(--chrome-bg-bar)" },
  success: { fg: "var(--ui-status-favorite)", border: "var(--ui-success-bg)", bg: "var(--ui-success-bg)" },
  error: { fg: "var(--ui-status-error)", border: "var(--ui-status-error)", bg: "var(--ui-danger-bg)" },
};

/** Another session's words (`peer::wire::quoted`). */
const QUOTED = /^│ /m;

/** A border instead of the bar, so that a wrapped row is marked too. */
function quotedLine(line: string, i: number) {
  if (!line.startsWith("│ ")) return <div key={i}>{line || "\u00a0"}</div>;
  return (
    <div key={i} data-peer-text style={{ borderLeft: "2px solid currentColor", paddingLeft: 8 }}>
      {line.slice(2) || "\u00a0"}
    </div>
  );
}

export const SystemMessage = memo(function SystemMessage({
  text,
  level = "info",
  tables,
}: {
  text: string;
  level?: string;
  tables?: ReportTableData[];
}) {
  const c = COLORS[level] ?? COLORS.info;
  const hasText = text != null && text.length > 0;
  return (
    <div
      style={{
        fontFamily: "var(--ui-mono)",
        fontSize: 12,
        color: c.fg,
        background: c.bg,
        border: `1px solid ${c.border}`,
        borderRadius: 4,
        padding: "6px 10px",
        userSelect: "text",
      }}
    >
      {hasText && (
        <div style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{QUOTED.test(text) ? text.split("\n").map(quotedLine) : text}</div>
      )}
      {tables?.map((t, i) => <ReportTable key={i} table={t} />)}
    </div>
  );
});
