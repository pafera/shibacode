import { memo, type CSSProperties } from "react";
import { diffLines, type DiffRow } from "../../lib/diff";

/** A normalized edit: the exact text being replaced and its replacement. */
type Edit = { old: string; new: string };

/** Pull `old_string`/`new_string` (or the `old`/`new` aliases) off one object. */
function pickEdit(e: unknown): Edit | null {
  if (!e || typeof e !== "object") return null;
  const o = e as Record<string, unknown>;
  const oldStr = o.old_string ?? o.old;
  const newStr = o.new_string ?? o.new;
  // Empty strings are valid (insertion has old "", deletion has new ""), so
  // the guard is on the type, not on emptiness.
  if (typeof oldStr !== "string" || typeof newStr !== "string") return null;
  return { old: oldStr, new: newStr };
}

/**
 * Parses an `edit_file` argument string into a path and its edits. Accepts the
 * single form `{path, old_string, new_string}` and the multi form `{path, edits:[...]}`.
 * Returns `null` on malformed/wrong-typed JSON so the caller can fall back.
 */
export function parseEditArgs(argsJson: string): { path: string; edits: Edit[] } | null {
  let obj: unknown;
  try {
    obj = JSON.parse(argsJson);
  } catch {
    return null;
  }
  if (!obj || typeof obj !== "object") return null;
  const o = obj as Record<string, unknown>;
  if (typeof o.path !== "string") return null;

  if (Array.isArray(o.edits)) {
    const edits: Edit[] = [];
    for (const raw of o.edits) {
      const e = pickEdit(raw);
      if (!e) return null;
      edits.push(e);
    }
    if (edits.length === 0) return null;
    return { path: o.path, edits };
  }

  const single = pickEdit(o);
  if (!single) return null;
  return { path: o.path, edits: [single] };
}

const COLORS = {
  border: "var(--chrome-border)",
  pathBg: "var(--chrome-bg-surface)",
  pathText: "var(--ui-accent-primary)",
  context: "var(--ui-text-dim)",
  removeText: "var(--ui-status-error)",
  removeBg: "var(--ui-danger-bg)",
  addText: "var(--ui-status-favorite)",
  addBg: "var(--ui-success-bg)",
  emptyBg: "var(--chrome-bg-deep)",
};

function gutterStyle(): CSSProperties {
  return {
    width: "2ch",
    textAlign: "right",
    padding: "1px 4px",
    color: COLORS.context,
    fontSize: 10,
    userSelect: "none",
    borderRight: `1px solid ${COLORS.border}`,
  };
}

function cellStyle(side: "left" | "right", row: DiffRow): CSSProperties {
  const base: CSSProperties = {
    padding: "1px 8px",
    whiteSpace: "pre-wrap",
    wordBreak: "break-word",
    verticalAlign: "top",
    borderRight: side === "left" ? `1px solid ${COLORS.border}` : undefined,
  };
  if (row.kind === "equal") return { ...base, color: COLORS.context };
  const value = side === "left" ? row.left : row.right;
  if (value === null) return { ...base, background: COLORS.emptyBg };
  return side === "left"
    ? { ...base, color: COLORS.removeText, background: COLORS.removeBg }
    : { ...base, color: COLORS.addText, background: COLORS.addBg };
}

function DiffRows({ rows, startLine }: { rows: DiffRow[]; startLine?: number }) {
  return (
    <table
      style={{
        borderCollapse: "collapse",
        width: "100%",
        tableLayout: "fixed",
        fontFamily: "var(--ui-mono)",
        fontSize: 12,
      }}
    >
      <thead>
        <tr>
          <th style={gutterStyle()}>#</th>
          <th
            style={{
              textAlign: "left",
              padding: "2px 8px",
              color: COLORS.context,
              fontWeight: "normal",
              fontSize: 10,
              letterSpacing: 0.5,
              borderBottom: `1px solid ${COLORS.border}`,
              borderRight: `1px solid ${COLORS.border}`,
            }}
          >
            BEFORE
          </th>
          <th style={gutterStyle()}>#</th>
          <th
            style={{
              textAlign: "left",
              padding: "2px 8px",
              color: COLORS.context,
              fontWeight: "normal",
              fontSize: 10,
              letterSpacing: 0.5,
              borderBottom: `1px solid ${COLORS.border}`,
            }}
          >
            AFTER
          </th>
        </tr>
      </thead>
      <tbody>
        {(() => {
          let leftNum = startLine ?? 1;
          let rightNum = startLine ?? 1;
          return rows.map((row, i) => {
            const leftGutter = row.left !== null ? String(leftNum++) : "";
            const rightGutter = row.right !== null ? String(rightNum++) : "";
            return (
              <tr key={i}>
                <td style={gutterStyle()}>{leftGutter}</td>
                <td style={cellStyle("left", row)}>{row.left ?? ""}</td>
                <td style={gutterStyle()}>{rightGutter}</td>
                <td style={cellStyle("right", row)}>{row.right ?? ""}</td>
              </tr>
            );
          });
        })()}
      </tbody>
    </table>
  );
}

/** Renders an `edit_file` call as a BEFORE/AFTER diff table; `null` if args don't parse. */
export const EditDiffTable = memo(function EditDiffTable({ arguments: argsJson, editLineStarts }: { arguments: string; editLineStarts?: number[] }) {
  const parsed = parseEditArgs(argsJson);
  if (!parsed) return null;
  const multi = parsed.edits.length > 1;
  return (
    <div
      className="edit-diff"
      style={{
        margin: "4px 0",
        border: `1px solid ${COLORS.border}`,
        borderRadius: 4,
        overflow: "hidden",
        userSelect: "text",
      }}
    >
      <div
        style={{
          background: COLORS.pathBg,
          color: COLORS.pathText,
          fontFamily: "var(--ui-mono)",
          fontSize: 12,
          padding: "3px 8px",
          borderBottom: `1px solid ${COLORS.border}`,
        }}
      >
        {parsed.path}
      </div>
      {parsed.edits.map((e, i) => (
        <div key={i}>
          {multi && (
            <div
              style={{
                color: COLORS.context,
                fontFamily: "var(--ui-mono)",
                fontSize: 10,
                padding: "2px 8px",
                background: COLORS.emptyBg,
                borderBottom: `1px solid ${COLORS.border}`,
              }}
            >
              edit {i + 1}/{parsed.edits.length}
            </div>
          )}
          <DiffRows rows={diffLines(e.old, e.new)} startLine={editLineStarts?.[i]} />
        </div>
      ))}
    </div>
  );
});
