import { memo, type CSSProperties } from "react";

/**
 * Renders a unified diff (`--- a/… / +++ b/… / @@ … @@ / ±/context lines`)
 * produced by core.
 *
 * The colour tokens are the ones `EditDiffTable` already uses for its
 * BEFORE/AFTER cells, so an approval diff and a transcript diff read the same.
 * What differs is only the shape: `EditDiffTable` renders a two-column table
 * from an `edit_file` argument pair, which cannot show a file's surrounding
 * context; this one renders whole-file hunks with their `@@` headers, which is
 * what the approval preview is for.
 *
 * Text is not re-diffed here. Whatever core sent — including its truncation
 * footer — is displayed verbatim, which is the point of computing the preview
 * in core in the first place.
 */
const COLORS = {
  border: "var(--chrome-border)",
  context: "var(--ui-text-dim)",
  removeText: "var(--ui-status-error)",
  removeBg: "var(--ui-danger-bg)",
  addText: "var(--ui-status-favorite)",
  addBg: "var(--ui-success-bg)",
  hunkText: "var(--ui-accent-primary)",
  hunkBg: "var(--chrome-bg-surface)",
  fileText: "var(--ui-accent-selected)",
};

type LineKind = "add" | "remove" | "hunk" | "file" | "context" | "note";

/** Classify one unified-diff line. `---`/`+++` are file headers, not
 *  removals/additions — checked before the single-character tags, or every
 *  diff would open with a red and a green line that mean nothing. */
export function classifyDiffLine(line: string): LineKind {
  if (line.startsWith("--- ") || line.startsWith("+++ ")) return "file";
  if (line.startsWith("@@")) return "hunk";
  if (line.startsWith("+")) return "add";
  if (line.startsWith("-")) return "remove";
  // Core's own annotations: the shared truncation footer and similar's
  // missing-final-newline marker. Neither is file content.
  if (line.startsWith("…[truncated") || line.startsWith("\\ No newline")) return "note";
  return "context";
}

function lineStyle(kind: LineKind): CSSProperties {
  const base: CSSProperties = {
    padding: "0 8px",
    whiteSpace: "pre-wrap",
    wordBreak: "break-word",
    minHeight: "1.4em",
  };
  switch (kind) {
    case "add":
      return { ...base, color: COLORS.addText, background: COLORS.addBg };
    case "remove":
      return { ...base, color: COLORS.removeText, background: COLORS.removeBg };
    case "hunk":
      return { ...base, color: COLORS.hunkText, background: COLORS.hunkBg };
    case "file":
      return { ...base, color: COLORS.fileText };
    case "note":
      return { ...base, color: COLORS.context, fontStyle: "italic" };
    default:
      return { ...base, color: COLORS.context };
  }
}

export const UnifiedDiffView = memo(function UnifiedDiffView({ diff }: { diff: string }) {
  // A trailing newline would otherwise render as a blank final row.
  const lines = (diff.endsWith("\n") ? diff.slice(0, -1) : diff).split("\n");
  return (
    <div
      className="unified-diff"
      style={{
        border: `1px solid ${COLORS.border}`,
        borderRadius: 4,
        overflowX: "auto",
        fontFamily: "var(--ui-mono)",
        fontSize: 12,
        lineHeight: 1.4,
        userSelect: "text",
      }}
    >
      {lines.map((l, i) => (
        <div key={i} style={lineStyle(classifyDiffLine(l))}>
          {l === "" ? " " : l}
        </div>
      ))}
    </div>
  );
});
