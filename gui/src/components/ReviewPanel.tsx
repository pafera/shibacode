import { useMemo, useState } from "react";
import { confirmCommand, revertHunk as revertHunkCmd } from "../bridge/commands";
import type { CommandOutcome, Review, ReviewFile, ReviewHunk } from "../types";
import { DialogButton } from "./DialogButton";
import { dialogBody, dialogPanel } from "./dialogChrome";
import { useEscapeClose } from "../hooks/useEscapeClose";
import { useFocusTrap } from "../hooks/useFocusTrap";

/**
 * Cumulative-change review panel. `/diff` opens read-only; `/commit`
 * opens with a pending commit that only runs on Commit — the opening command
 * does not perform it, see `confirm_command`. `onUndo` runs `/undo`.
 */
export function ReviewPanel({ review, cwd, onDone, onClose, onUndo }: {
  review: Review;
  cwd: string;
  onDone: (o: CommandOutcome) => void;
  onClose: () => void;
  /** Runs `/undo`. Omitted when no session can take the command. */
  onUndo?: () => Promise<void> | void;
}) {
  useEscapeClose(true, onClose);
  const containerRef = useFocusTrap(true);
  const [selected, setSelected] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmUndo, setConfirmUndo] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const totals = useMemo(() => {
    let added = 0, removed = 0;
    for (const f of review.files) { added += f.added; removed += f.removed; }
    return { files: review.files.length, added, removed };
  }, [review.files]);

  const file = review.files[selected];

  async function confirm() {
    if (!review.confirm || busy) return;
    setBusy(true);
    try {
      // The reviewed set, not "whatever the tree holds now": a file written
      // after this panel opened is never committed by this confirmation.
      const paths = review.files.map((f) => f.path);
      const outcome = await confirmCommand(cwd, review.confirm, review.message ?? "", paths);
      onDone(outcome);
      onClose();
    } catch (e) {
      setError(String(e)); // surface in-panel, not console-only
      setBusy(false);
    }
  }

  /**
   * Revert one hunk of one file on disk.
   *
   * Offered only on a read-only `/diff`: while a commit is pending the review
   * IS the approval, and rewriting the tree underneath it would mean approving
   * one change set and committing another. Same rule as the TUI's `r` key.
   */
  async function revertHunk(path: string, index: number) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const outcome = await revertHunkCmd(cwd, path, index);
      setNote(outcome.text ?? "reverted");
      // The revert moved the working tree, and every remaining hunk's line
      // numbers moved with it — close rather than leave the panel rendering
      // numbers that no longer describe the file.
      onDone(outcome);
      onClose();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  async function undo() {
    if (!onUndo || busy) return;
    setBusy(true);
    try {
      await onUndo();
      onClose();
    } catch (e) {
      setError(String(e));
      setBusy(false);
    }
  }

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-label="Review changes"
      onMouseDown={onClose}
      style={{
        position: "fixed", inset: 0, background: "rgba(0,0,0,0.55)",
        display: "flex", alignItems: "center", justifyContent: "center", zIndex: 20,
      }}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          ...dialogPanel("min(760px, 88%)", "min(1100px, 95%)"),
          background: "var(--bg-panel, #1b1f25)", color: "var(--text, #e6eaef)",
          border: "1px solid var(--border, #2a2f38)", borderRadius: 10,
          width: "min(1100px, 95%)", height: "min(760px, 88%)",
        }}
      >
        <header style={{ flexShrink: 0, padding: "10px 14px", borderBottom: "1px solid var(--border, #2a2f38)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <strong>
            Review — {totals.files} file{totals.files === 1 ? "" : "s"}{" "}
            <span style={{ color: "#71c495" }}>+{totals.added}</span>{" "}
            <span style={{ color: "#f4837f" }}>-{totals.removed}</span>
          </strong>
          <DialogButton onClick={onClose} bg="var(--ui-control-surface)">Close</DialogButton>
        </header>

        <div style={{ display: "flex", flex: 1, minHeight: 0 }}>
          <nav style={{ width: 280, overflowY: "auto", borderRight: "1px solid var(--border, #2a2f38)" }}>
            {review.files.map((f, i) => (
              <button
                key={f.path}
                onClick={() => setSelected(i)}
                style={{
                  display: "block", width: "100%", textAlign: "left", padding: "6px 10px",
                  background: i === selected ? "var(--bg-soft, #22262e)" : "transparent",
                  border: "none", color: "inherit", cursor: "pointer", fontSize: 12,
                }}
              >
                <span style={{ color: kindColor(f.kind), fontWeight: 700, marginRight: 6 }}>{f.kind}</span>
                <span style={{ wordBreak: "break-all" }}>{f.path}</span>
                <span style={{ color: "#7b8391", marginLeft: 6 }}>
                  {f.binary ? "(binary)" : `+${f.added} -${f.removed}`}
                </span>
              </button>
            ))}
          </nav>
          <section style={{ ...dialogBody({ minWidth: 0, overflowX: "auto" }) }}>
            {file ? (
              <FileDiff
                file={file}
                onRevertHunk={review.confirm ? undefined : (i) => revertHunk(file.path, i)}
                busy={busy}
              />
            ) : (
              <p style={{ padding: 14 }}>No file selected.</p>
            )}
          </section>
        </div>

        {(review.confirm || error || note || onUndo) && (
          <footer style={{ flexShrink: 0, padding: "10px 14px", borderTop: "1px solid var(--border, #2a2f38)", display: "flex", gap: 10, alignItems: "center" }}>
            {error && <span style={{ color: "#f4837f", flex: 1 }}>{error}</span>}
            {!error && note && <span style={{ color: "#71c495", flex: 1 }}>{note}</span>}
            {review.confirm && !error && (
              <span style={{ flex: 1 }}>
                Commit all {totals.files} file{totals.files === 1 ? "" : "s"} as{" "}
                <em>“{review.message}”</em>?
              </span>
            )}
            {/* Two clicks, not a modal-over-modal, to confirm this disk-reverting action. */}
            {onUndo && !review.confirm && !error && (
              <span style={{ flex: 1, color: confirmUndo ? "#f4b183" : "#7b8391" }}>
                {confirmUndo
                  ? "Undo reverts the last agent turn's file changes on disk. Click again to confirm."
                  : "Undo reverts the last agent turn's file changes, including ones bash made."}
              </span>
            )}
            {onUndo && !review.confirm && (
              <DialogButton
                onClick={() => (confirmUndo ? undo() : setConfirmUndo(true))}
                disabled={busy}
                bg="var(--ui-control-surface)"
              >
                {busy ? "Undoing…" : confirmUndo ? "Confirm undo" : "Undo last turn"}
              </DialogButton>
            )}
            {review.confirm && (
              <>
                <DialogButton onClick={onClose} disabled={busy} bg="var(--ui-control-surface)">Cancel</DialogButton>
                <DialogButton onClick={confirm} disabled={busy} bg="var(--ui-accent-primary)">{busy ? "Committing…" : "Commit"}</DialogButton>
              </>
            )}
          </footer>
        )}
      </div>
    </div>
  );
}

function kindColor(kind: string): string {
  if (kind === "A") return "#71c495";
  if (kind === "D") return "#f4837f";
  return "#dcb45c";
}

/**
 * Line-level diff for one file, split into the backend's hunks so each can be
 * reverted on its own. `onRevertHunk` absent means the file is not revertable
 * here — a binary file, or a review with a commit pending.
 */
function FileDiff({ file, onRevertHunk, busy }: {
  file: ReviewFile;
  onRevertHunk?: (index: number) => void;
  busy?: boolean;
}) {
  const rows = useMemo(() => diffLines(file.before, file.after), [file.before, file.after]);
  const groups = useMemo(() => groupRowsByHunk(rows, file.hunks ?? []), [rows, file.hunks]);
  if (file.binary) {
    return <p style={{ padding: 14, color: "#7b8391" }}>Binary file — no line diff.</p>;
  }
  return (
    <div style={{ fontSize: 12, lineHeight: 1.5, fontFamily: "var(--ui-mono)" }}>
      {groups.map((g, gi) => (
        <div key={gi}>
          {g.hunk && (
            <div style={{
              display: "flex", alignItems: "center", gap: 8, padding: "4px 12px",
              background: "var(--bg-soft, #22262e)", color: "#7b8391",
              borderTop: gi === 0 ? "none" : "1px solid var(--border, #2a2f38)",
            }}>
              <span>{g.hunk.header}</span>
              <span style={{ color: "#71c495" }}>+{g.hunk.added}</span>
              <span style={{ color: "#f4837f" }}>-{g.hunk.removed}</span>
              {onRevertHunk && g.hunkIndex !== undefined && (
                <button
                  onClick={() => onRevertHunk(g.hunkIndex!)}
                  disabled={busy}
                  style={{
                    marginLeft: "auto", background: "var(--ui-control-surface, #2a2f38)",
                    color: "inherit", border: "1px solid var(--border, #3a4049)",
                    borderRadius: 4, padding: "1px 8px", cursor: busy ? "default" : "pointer",
                    fontSize: 11,
                  }}
                >
                  Revert hunk
                </button>
              )}
            </div>
          )}
          <pre style={{ margin: 0, padding: "4px 0" }}>
            {g.rows.map((r, i) => (
              <div
                key={i}
                style={{
                  padding: "0 12px", whiteSpace: "pre-wrap", wordBreak: "break-word",
                  background: r.tag === "+" ? "rgba(45,120,70,0.22)" : r.tag === "-" ? "rgba(150,50,50,0.22)" : "transparent",
                  color: r.tag === "+" ? "#9fe0b8" : r.tag === "-" ? "#ffaaaa" : "#99a0ab",
                }}
              >
                {/* Glyph carries the meaning — add/remove is never colour-only. */}
                <span style={{ opacity: 0.7, userSelect: "none" }}>{r.tag === " " ? " " : r.tag}</span>{" "}
                {r.text}
              </div>
            ))}
          </pre>
        </div>
      ))}
    </div>
  );
}

export interface RowGroup {
  /** The hunk these rows belong to, or absent for unchanged context between hunks. */
  hunk?: ReviewHunk;
  hunkIndex?: number;
  rows: DiffLine[];
}

/**
 * Partition rendered rows into the backend's hunks.
 *
 * Rows are walked with an `after`-side line counter, because that is the axis
 * the backend's hunk ranges are expressed on: a `-` row consumes no `after`
 * line, a `+` or context row consumes one. Rows outside every hunk range are
 * emitted as an unlabelled group so nothing is dropped from the display.
 *
 * Exported for tests: a mis-partition would put a Revert button next to lines
 * it does not revert, which is the one defect this feature must not have.
 */
export function groupRowsByHunk(rows: DiffLine[], hunks: ReviewHunk[]): RowGroup[] {
  if (!hunks.length) return rows.length ? [{ rows }] : [];
  const out: RowGroup[] = [];
  let current: RowGroup | null = null;
  let after = 0;
  for (const r of rows) {
    // A removal consumes no `after` line, so it is attributed to whichever
    // hunk covers the line that follows it.
    const line = after;
    const idx = hunks.findIndex((h) => line >= h.after_start && line < h.after_end);
    const key = idx === -1 ? undefined : idx;
    if (!current || current.hunkIndex !== key) {
      current = key === undefined
        ? { rows: [] }
        : { hunk: hunks[key], hunkIndex: key, rows: [] };
      out.push(current);
    }
    current.rows.push(r);
    if (r.tag !== "-") after += 1;
  }
  return out.filter((g) => g.rows.length > 0);
}

export interface DiffLine { tag: "+" | "-" | " "; text: string }

/**
 * Minimal LCS-free line diff: walks both sides, grouping the divergent block
 * between two matching anchors as removals then additions. Exported for tests.
 */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = before.length ? before.replace(/\n$/, "").split("\n") : [];
  const b = after.length ? after.replace(/\n$/, "").split("\n") : [];
  const out: DiffLine[] = [];
  let i = 0, j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      out.push({ tag: " ", text: a[i] });
      i++; j++;
      continue;
    }
    // Bounded lookahead to re-sync; beyond it, fall back to a full replacement.
    const WINDOW = 200;
    let sync: { di: number; dj: number } | null = null;
    outer: for (let d = 1; d <= WINDOW; d++) {
      for (let k = 0; k <= d; k++) {
        const di = i + k, dj = j + (d - k);
        if (di < a.length && dj < b.length && a[di] === b[dj]) {
          sync = { di, dj };
          break outer;
        }
      }
    }
    const endA = sync ? sync.di : a.length;
    const endB = sync ? sync.dj : b.length;
    for (; i < endA; i++) out.push({ tag: "-", text: a[i] });
    for (; j < endB; j++) out.push({ tag: "+", text: b[j] });
    if (!sync) break;
  }
  return out;
}
