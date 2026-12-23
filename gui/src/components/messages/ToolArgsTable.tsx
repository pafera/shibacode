import { memo, useMemo } from "react";
import { useFindHit } from "../../lib/findContext";

interface Props {
  argsJson: string;
  open: boolean;
  previewLines?: number;
}

/**
 * Format a JSON value as a displayable string for the value cell.
 * Scalars render as-is; objects/arrays as formatted JSON.
 */
function formatVal(v: unknown): string {
  if (v === null) return "null";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return JSON.stringify(v, null, 2);
}

/**
 * Renders a tool-call JSON argument string as an alphabetized key-value table.
 * Collapsed (`open={false}`) shows only `previewLines` rows; malformed/non-object
 * JSON falls back to a raw `<pre>`.
 */
export const ToolArgsTable = memo(function ToolArgsTable({ argsJson, open, previewLines = 2 }: Props) {
  const parsed = useMemo(() => {
    if (!argsJson) return null;
    try {
      const v = JSON.parse(argsJson);
      if (!v || typeof v !== "object" || Array.isArray(v)) return null;
      return v as Record<string, unknown>;
    } catch {
      return null;
    }
  }, [argsJson]);

  // What is on screen once expanded: decoded values, not the JSON escapes.
  const hit = useFindHit(
    parsed ? Object.entries(parsed).map(([k, v]) => `${k}\n${formatVal(v)}`).join("\n") : argsJson,
  );

  // Fallback: raw text preview (for malformed JSON, arrays, scalars)
  if (parsed === null) {
    return (
      <RawFallback text={argsJson} open={open || hit} previewLines={previewLines} />
    );
  }

  const entries = Object.entries(parsed).sort(([a], [b]) => a.localeCompare(b));
  const totalRows = entries.length;
  const tailHidden = totalRows - previewLines;
  const showAll = open || hit || tailHidden <= 1;
  const visible = showAll ? entries : entries.slice(0, previewLines);
  const hidden = showAll ? 0 : tailHidden;

  if (totalRows === 0) return null;

  return (
    <table
      style={{
        margin: "4px 0 0 0",
        borderCollapse: "collapse",
        background: "var(--chrome-bg-deep)",
        borderRadius: 4,
        fontFamily: "var(--ui-mono)",
        fontSize: 12,
        color: "var(--ui-text-primary)",
      }}
    >
      <tbody>
        {visible.map(([key, val]) => (
          <tr key={key}>
            <td
              style={{
                padding: "3px 8px",
                verticalAlign: "top",
                color: "var(--ui-accent-primary)",
                whiteSpace: "nowrap",
                userSelect: "text",
              }}
            >
              {key}
            </td>
            <td
              style={{
                padding: "3px 8px",
                verticalAlign: "top",
                whiteSpace: "pre-wrap",
                wordBreak: "break-word",
                userSelect: "text",
              }}
            >
              {typeof val === "object" && val !== null ? (
                <pre
                  style={{
                    margin: 0,
                    background: "transparent",
                    border: "none",
                    color: "var(--ui-text-primary)",
                    fontSize: 12,
                    fontFamily: "var(--ui-mono)",
                    whiteSpace: "pre-wrap",
                    wordBreak: "break-word",
                  }}
                >
                  {formatVal(val)}
                </pre>
              ) : (
                <span style={{ color: "var(--ui-text-primary)" }}>
                  {formatVal(val)}
                </span>
              )}
            </td>
          </tr>
        ))}
        {hidden > 0 && (
          <tr>
            <td
              colSpan={2}
              style={{
                padding: "3px 8px",
                color: "var(--ui-text-dim)",
                fontStyle: "italic",
                fontSize: 11,
                textAlign: "center",
                userSelect: "text",
              }}
            >
              …{hidden} more
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
});

/** Fallback component for non-parsable or non-object JSON — renders raw text with preview. */
function RawFallback({
  text,
  open,
  previewLines,
}: {
  text: string;
  open: boolean;
  previewLines: number;
}) {
  if (!text) return null;

  const body = text.endsWith("\n") ? text.slice(0, -1) : text;
  const lines = body.split("\n");
  const truncated = lines.length > previewLines;
  const shown = open || !truncated ? text : lines.slice(0, previewLines).join("\n");

  return (
    <pre
      style={{
        margin: "4px 0 0 0",
        padding: "8px",
        background: "var(--chrome-bg-deep)",
        border: "none",
        borderRadius: 4,
        overflowX: "auto",
        color: "var(--ui-text-primary)",
        fontSize: 12,
        whiteSpace: "pre-wrap",
        userSelect: "text",
      }}
    >
      {shown}
    </pre>
  );
}
