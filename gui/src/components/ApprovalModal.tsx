import { useEffect, useMemo, useRef, useState } from "react";
import { ToolArgsTable } from "./messages/ToolArgsTable";
import { UnifiedDiffView } from "./messages/UnifiedDiffView";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { DialogButton } from "./DialogButton";
import { dialogBody, dialogPanel } from "./dialogChrome";
import { approvalPreview } from "../bridge/commands";
import type { ApprovalMeta, ApprovalPreview } from "../types";

interface ApprovalReq {
  tool_name: string;
  arguments: string;
  reason: string;
  cacheable: boolean;
  directory_cacheable: boolean;
  file_cacheable: boolean;
  parent_dir_cacheable: boolean;
  /** Bash command's binary (e.g. "git") — gates always/never binary buttons. */
  binary_candidate: string | null;
  /** Path a file-tool approval would persist as a glob — gates always/never path buttons. */
  glob_candidate: string | null;
  /** The subagent that made the call, or null/absent for the session's own.
   *  Gates the session-wide mode switches, exactly as in the TUI. */
  subagent_id?: number | null;
  /** QUA-6: per-tool display rules resolved in core. This component classifies
   *  nothing itself — a second `tool_name` list in TypeScript is exactly how
   *  the TUI and the GUI drift apart. */
  meta: ApprovalMeta;
}

/** A session-wide "stop asking" switch offered by the footer. */
export type ApprovalModeSwitch = "agent" | "auto_approve";

interface ApprovalModalProps {
  req: ApprovalReq;
  /** Project root the pending call's relative paths resolve against. */
  cwd: string;
  /** `edited` accompanies `approve_edited` only (UX-2); `hunks` accompanies
   *  `approve_hunks` only: one mask per preview, one entry per hunk. */
  onDecide: (decision: string, edited?: string, hunks?: boolean[][]) => void;
  /** Set when the last decision failed to reach the backend. */
  decideError?: string | null;
  /** Session modes as the host reports them. A switch is offered only while
   *  its mode is off — the same rule as the TUI's
   *  `ToolApprovalView::mode_switches`, so neither front-end can advertise a
   *  switch that cannot change anything. */
  agentMode?: boolean;
  autoApproveMode?: boolean;
  /** Approve this call AND turn the mode on. Absent = no switches offered: a
   *  button with nothing behind it is worse than no button. */
  onEnableMode?: (mode: ApprovalModeSwitch) => void;
}

/** The value of one string field of the pending call's arguments, or null. */
function argField(req: ApprovalReq, field: string | null): string | null {
  if (field == null) return null;
  try {
    const v = JSON.parse(req.arguments)?.[field];
    return typeof v === "string" ? v : null;
  } catch {
    return null;
  }
}

/**
 * The tool-approval dialog.
 *
 * Layout: a fixed header (what is being asked), one scrollable body (what the
 * call would do) and a pinned footer (what you can answer). The footer is a
 * sibling of the scroll region rather than its last child, so the decision is
 * never scrolled out of reach — the previous version put ~10 stacked
 * full-width buttons inside the scroller and capped the body with
 * `calc(90vh - 220px)`, a magic number that both hid the actions on a long
 * diff and left dead space on a short one. Secondary answers (grants, the
 * hunk picker, the editor) sit in an auto-fitting grid so a fully cacheable
 * call costs two rows instead of nine.
 */
export function ApprovalModal({
  req,
  cwd,
  onDecide,
  decideError,
  agentMode = false,
  autoApproveMode = false,
  onEnableMode,
}: ApprovalModalProps) {
  const containerRef = useFocusTrap(true, { guardTyping: true });
  const plan = argField(req, req.meta.prose_field);
  const editable = argField(req, req.meta.editable_field);
  // UX-2: null until the user opens the editor; then the text that will run.
  const [edited, setEdited] = useState<string | null>(null);
  const editRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => { setEdited(null); }, [req.arguments, req.tool_name]);
  const editing = edited != null;
  useEffect(() => { if (editing) editRef.current?.focus(); }, [editing]);
  // What the call would actually change. Computed in core
  // so the TUI renders the same thing; an empty
  // result means "this tool writes no files" and the argument table stands.
  //
  // Safe to fetch lazily: the tool is parked waiting on this modal, so nothing
  // can move the file under the preview between the read and the decision.
  // Starts empty and is only ever *set* to a non-empty result: most approvals
  // are for tools that write no files, and a state update that changes nothing
  // is a re-render (and, under test, an act() warning) for no reason.
  const [preview, setPreview] = useState<ApprovalPreview[]>([]);
  const [previewError, setPreviewError] = useState<string | null>(null);
  // Per-hunk selection, null outside that mode. Offered only
  // when core split EVERY previewed file — its rule, not one made up here.
  const [hunkMask, setHunkMask] = useState<boolean[][] | null>(null);
  useEffect(() => { setHunkMask(null); }, [req.arguments, req.tool_name]);
  const hunkable =
    req.meta.hunk_selectable && preview.length > 0 && preview.every((p) => (p.hunks?.length ?? 0) > 0);
  const picking = hunkMask != null;
  const hunkTotal = hunkMask?.reduce((n, m) => n + m.length, 0) ?? 0;
  const hunkKept = hunkMask?.reduce((n, m) => n + m.filter(Boolean).length, 0) ?? 0;
  const toggleHunk = (fi: number, hi: number) =>
    setHunkMask((m) => m && m.map((row, i) => (i !== fi ? row : row.map((v, j) => (j === hi ? !v : v)))));
  // Fields core says the diff preview already shows in a better form. Dropped
  // here rather than printed twice — the same suppression the TUI applies,
  // from the same list.
  const argsJson = useMemo(() => {
    // Only once a diff is actually up: with no preview these fields are the
    // only description of the change there is.
    if (req.meta.hidden_fields.length === 0 || preview.length === 0) return req.arguments;
    try {
      const o = JSON.parse(req.arguments);
      if (o == null || typeof o !== "object") return req.arguments;
      for (const f of req.meta.hidden_fields) delete o[f];
      return JSON.stringify(o);
    } catch {
      return req.arguments;
    }
  }, [req.arguments, req.meta.hidden_fields, preview.length]);
  useEffect(() => {
    let cancelled = false;
    approvalPreview(cwd, req.tool_name, req.arguments)
      .then((p) => {
        if (!cancelled && Array.isArray(p) && p.length > 0) setPreview(p);
      })
      // A failed preview must never block the decision — the argument table is
      // still there, and the note says why the diff is missing.
      .catch((e) => { if (!cancelled) setPreviewError(String(e)); });
    return () => { cancelled = true; setPreview([]); setPreviewError(null); };
  }, [cwd, req.tool_name, req.arguments]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      // No Enter handler: `data-autofocus` focuses Approve, browser activates it on Enter.
      // While the editor is open, Escape closes it — a keystroke that denied
      // the call from inside a text field would be a trap.
      if (e.key !== "Escape") return;
      // Only an Escape aimed at this dialog: a background tab's modal stays mounted.
      const t = e.target;
      if (t instanceof Node && t !== document.body && !containerRef.current?.contains(t)) return;
      if (edited != null) { setEdited(null); return; }
      // Escape backs out of hunk picking; it does not deny the call.
      if (hunkMask != null) { setHunkMask(null); return; }
      onDecide("deny");
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onDecide, edited, hunkMask]);

  // Same rule as the TUI's `ToolApprovalView::mode_switches`: a switch is
  // offered only while its mode is off, and never on a subagent's prompt — a
  // `no_bypass` worker runs with its own bypass flags pinned to false, so the
  // switch would approve this call and change nothing about the next one.
  const ownCall = (req.subagent_id ?? null) === null;
  const modeSwitches: { mode: ApprovalModeSwitch; label: string; title: string; bg: string }[] =
    onEnableMode == null || !ownCall
      ? []
      : [
          ...(agentMode
            ? []
            : [{
                mode: "agent" as const,
                label: "Agent mode — no more prompts",
                title:
                  "Approve this call, then run every later tool call without asking — inside and outside the project. Session-only; the mode menu turns it off.",
                bg: "var(--ui-danger-bg)",
              }]),
          ...(autoApproveMode
            ? []
            : [{
                mode: "auto_approve" as const,
                label: "Auto-approve in project",
                title:
                  "Approve this call, then skip prompts for later calls inside the project. Calls outside it still ask.",
                bg: "var(--ui-selected-row-bg)",
              }]),
        ];
  const hasGrants =
    hunkable ||
    editable != null ||
    req.cacheable ||
    req.file_cacheable ||
    req.parent_dir_cacheable ||
    req.directory_cacheable ||
    req.binary_candidate != null ||
    req.glob_candidate != null;

  return (
    <div
      ref={containerRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label="Tool approval"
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
        if (e.target !== e.currentTarget) return;
        if (edited != null) { setEdited(null); return; }
        if (hunkMask != null) { setHunkMask(null); return; }
        onDecide("deny");
      }}
    >
      <div
        style={{
          background: "var(--chrome-bg-surface)",
          border: "1px solid var(--chrome-border)",
          borderRadius: 8,
          ...dialogPanel("90%", "95%"),
          // Readable measure, not the whole window: a dialog that stretches to
          // 1600px pushes its own reason line 1500px away from its buttons.
          width: "min(920px, 95%)",
          boxShadow: "0 16px 48px rgba(0, 0, 0, 0.45)",
          fontFamily: "var(--ui-mono)",
          color: "var(--ui-text-secondary)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header — what is being asked. Never scrolls. */}
        <div
          style={{
            flexShrink: 0,
            padding: "18px 24px 14px",
            borderBottom: "1px solid var(--chrome-border)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span
              style={{
                fontSize: 13,
                fontWeight: "bold",
                color: "var(--ui-status-waiting)",
              }}
            >
              {plan != null ? "Plan approval — exit plan mode" : "Tool approval required"}
            </span>
            {req.meta.destructive && (
              <span
                style={{
                  padding: "1px 6px",
                  borderRadius: 3,
                  fontSize: 10,
                  background: "var(--ui-danger-bg)",
                  color: "var(--ui-text-primary)",
                }}
              >
                ⚠ DESTRUCTIVE
              </span>
            )}
            <span style={{ flex: 1 }} />
            <span
              style={{
                padding: "1px 8px",
                borderRadius: 10,
                fontSize: 11,
                background: "var(--ui-control-surface)",
                color: "var(--ui-text-primary)",
                whiteSpace: "nowrap",
              }}
            >
              {req.tool_name}
              {req.subagent_id != null ? ` · subagent ${req.subagent_id}` : ""}
            </span>
          </div>
          <div style={{ fontSize: 12, color: "var(--ui-text-muted)", marginTop: 8 }}>
            {req.reason}
          </div>
        </div>

        {/* Body — the only scroll region: what the call would do. */}
        <div
          data-testid="approval-body"
          style={{ ...dialogBody({ padding: "16px 24px" }) }}
        >
          {plan != null ? (
            <pre
              style={{
                margin: 0,
                whiteSpace: "pre-wrap",
                wordBreak: "break-word",
                fontSize: 12,
                color: "var(--ui-text-secondary)",
              }}
            >
              {plan}
            </pre>
          ) : (
            <>
              {hunkMask != null && (
                <div data-testid="hunk-picker">
                  <div style={{ fontSize: 11, color: "var(--ui-accent-selected)", marginBottom: 10 }}>
                    Choose the hunks to write — unticked hunks are not written, and the model is told which.
                  </div>
                  {preview.map((p, fi) => (
                    <div key={`${p.path}-${fi}`} style={{ marginBottom: 12 }}>
                      <div style={{ fontSize: 11, color: "var(--ui-text-secondary)", marginBottom: 6 }}>{p.path}</div>
                      {p.hunks.map((h, hi) => (
                        <div key={hi} style={{ marginBottom: 8, opacity: hunkMask[fi]?.[hi] ? 1 : 0.55 }}>
                          <label style={{ display: "block", fontSize: 11, marginBottom: 4, cursor: "pointer" }}>
                            <input
                              type="checkbox"
                              checked={hunkMask[fi]?.[hi] ?? false}
                              onChange={() => toggleHunk(fi, hi)}
                              aria-label={`${p.path} hunk ${hi + 1} of ${p.hunks.length}`}
                              style={{ marginRight: 6 }}
                            />
                            {`hunk ${hi + 1}/${p.hunks.length}  +${h.added} −${h.removed}`}
                          </label>
                          <UnifiedDiffView diff={h.diff} />
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              )}
              {hunkMask == null && preview.length > 0 && (
                <div style={{ marginBottom: 12 }}>
                  {preview.map((p, i) => (
                    <div key={`${p.path}-${i}`} style={{ marginBottom: 10 }}>
                      <div style={{ fontSize: 11, color: "var(--ui-text-secondary)", marginBottom: 6 }}>
                        {p.summary}
                        {p.truncated && (
                          <span style={{ color: "var(--ui-text-dim)" }}> · diff truncated</span>
                        )}
                        {!p.applied && p.diff !== "" && (
                          <span style={{ color: "var(--ui-status-waiting)" }}>
                            {" "}· showing the requested replacement only
                          </span>
                        )}
                      </div>
                      {p.diff !== "" && <UnifiedDiffView diff={p.diff} />}
                    </div>
                  ))}
                </div>
              )}
              {previewError && (
                <div style={{ fontSize: 11, color: "var(--ui-status-error)", marginBottom: 10 }}>
                  change preview unavailable: {previewError}
                </div>
              )}
              {/* Collapsed once a diff is up: the diff is the readable form of
                  the same change, and the raw args stay one click away. */}
              <ToolArgsTable argsJson={argsJson} open={preview.length === 0} />
              {/* UX-2: what will actually run. Shown instead of a second copy
                  of the model's text, so the modal cannot disagree with itself
                  about which command is about to execute. */}
              {edited != null && (
                <div style={{ marginTop: 14 }}>
                  <label
                    htmlFor="approval-edit-command"
                    style={{ display: "block", fontSize: 11, color: "var(--ui-accent-selected)", marginBottom: 6 }}
                  >
                    Edit command — this is what will run
                  </label>
                  <input
                    id="approval-edit-command"
                    ref={editRef}
                    value={edited}
                    onChange={(e) => setEdited(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") { e.preventDefault(); onDecide("approve_edited", edited); }
                    }}
                    spellCheck={false}
                    style={{
                      width: "100%",
                      boxSizing: "border-box",
                      fontFamily: "var(--ui-mono)",
                      fontSize: 12,
                      padding: "6px 8px",
                      color: "var(--ui-text-primary)",
                      background: "var(--chrome-bg-inset, var(--chrome-bg-surface))",
                      border: "1px solid var(--ui-accent-selected)",
                      borderRadius: 4,
                    }}
                  />
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer — the answers. A sibling of the scroll region, so it is
            always visible however long the diff is. */}
        <div
          data-testid="approval-footer"
          style={{
            flexShrink: 0,
            // Pinned, but never taller than the panel: a fully cacheable call
            // on a short window still scrolls to its grant rows rather than
            // clipping them. The primary Approve/Deny row stays first.
            maxHeight: "70%",
            overflowY: "auto",
            padding: "14px 24px 18px",
            borderTop: "1px solid var(--chrome-border)",
            background: "var(--chrome-bg-surface)",
          }}
        >
          {decideError != null && (
            <div style={{ fontSize: 11, color: "var(--ui-status-error)", marginBottom: 10 }}>
              decision not sent — try again: {decideError}
            </div>
          )}

          {/* Primary answers, side by side: the two that end the prompt. */}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {picking ? (
              <>
                <DialogButton
                  onClick={() => onDecide("approve_hunks", undefined, hunkMask ?? [])}
                  disabled={hunkKept === 0}
                  bg="var(--ui-success-bg)"
                  style={primaryBtn}
                >
                  {`Approve the selected hunks (${hunkKept} of ${hunkTotal})`}
                </DialogButton>
                <DialogButton
                  onClick={() => setHunkMask(null)}
                  bg="var(--ui-control-surface)"
                  style={secondaryBtn}
                >
                  Back to the whole change
                </DialogButton>
              </>
            ) : edited != null ? (
              <>
                <DialogButton
                  onClick={() => onDecide("approve_edited", edited)}
                  bg="var(--ui-success-bg)"
                  style={primaryBtn}
                >
                  Approve the edited command
                </DialogButton>
                <DialogButton
                  onClick={() => setEdited(null)}
                  bg="var(--ui-control-surface)"
                  style={secondaryBtn}
                >
                  Cancel edit
                </DialogButton>
              </>
            ) : (
              <>
                <DialogButton
                  autoFocus
                  onClick={() => onDecide("approve")}
                  bg="var(--ui-success-bg)"
                  style={primaryBtn}
                >
                  Approve
                </DialogButton>
                <DialogButton
                  onClick={() => onDecide("deny")}
                  bg="var(--ui-danger-bg)"
                  style={secondaryBtn}
                >
                  Deny
                </DialogButton>
              </>
            )}
            {(picking || edited != null) && (
              <DialogButton
                onClick={() => onDecide("deny")}
                bg="var(--ui-danger-bg)"
                style={secondaryBtn}
              >
                Deny
              </DialogButton>
            )}
          </div>

          {/* Everything that answers more than "this call": a compact grid,
              so a fully cacheable prompt costs one row, not nine. */}
          {!picking && edited == null && hasGrants && (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
                gap: 8,
                marginTop: 10,
              }}
            >
              {hunkable && (
                <DialogButton
                  onClick={() => setHunkMask(preview.map((p) => p.hunks.map(() => true)))}
                  bg="var(--ui-control-surface)"
                  style={fullWidthBtn}
                >
                  Choose hunks to approve…
                </DialogButton>
              )}
              {editable != null && (
                <DialogButton
                  onClick={() => setEdited(editable)}
                  bg="var(--ui-control-surface)"
                  style={fullWidthBtn}
                >
                  Edit the command before approving…
                </DialogButton>
              )}
              {req.cacheable && (
                <DialogButton
                  onClick={() => onDecide("approve_always")}
                  bg="var(--ui-selected-row-bg)"
                  style={fullWidthBtn}
                >
                  Approve for this session
                </DialogButton>
              )}
              {req.file_cacheable && (
                <DialogButton
                  onClick={() => onDecide("approve_always_file")}
                  bg="var(--ui-selected-row-bg)"
                  style={fullWidthBtn}
                >
                  Approve always for this file
                </DialogButton>
              )}
              {req.parent_dir_cacheable && (
                <DialogButton
                  onClick={() => onDecide("approve_always_parent_directory")}
                  bg="var(--ui-selected-row-bg)"
                  style={fullWidthBtn}
                >
                  Approve always for this directory (parent)
                </DialogButton>
              )}
              {req.directory_cacheable && (
                <DialogButton
                  onClick={() => onDecide("approve_always_directory")}
                  bg="var(--ui-selected-row-bg)"
                  style={fullWidthBtn}
                >
                  Approve always for this directory
                </DialogButton>
              )}
              {req.binary_candidate != null && (
                <DialogButton
                  onClick={() => onDecide("approve_always_binary")}
                  bg="var(--ui-selected-row-bg)"
                  style={fullWidthBtn}
                >
                  {`Always allow \`${req.binary_candidate}\` commands`}
                </DialogButton>
              )}
              {req.binary_candidate != null && (
                <DialogButton
                  onClick={() => onDecide("deny_always_binary")}
                  bg="var(--ui-danger-bg)"
                  style={fullWidthBtn}
                >
                  {`Never allow \`${req.binary_candidate}\` commands`}
                </DialogButton>
              )}
              {req.glob_candidate != null && (
                <DialogButton
                  onClick={() => onDecide("approve_always_glob")}
                  bg="var(--ui-selected-row-bg)"
                  style={fullWidthBtn}
                >
                  Always allow this path
                </DialogButton>
              )}
              {req.glob_candidate != null && (
                <DialogButton
                  onClick={() => onDecide("deny_always_glob")}
                  bg="var(--ui-danger-bg)"
                  style={fullWidthBtn}
                >
                  Never allow this path
                </DialogButton>
              )}
            </div>
          )}

          {/* The way out of a run full of prompts: approve this call and turn
              the mode on with it. Last, quietest, and never the default. */}
          {modeSwitches.length > 0 && (
            <div
              data-testid="mode-switches"
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                flexWrap: "wrap",
                marginTop: 14,
                paddingTop: 12,
                borderTop: "1px dashed var(--chrome-border)",
              }}
            >
              <span style={{ fontSize: 11, color: "var(--ui-text-muted)" }}>
                Or approve this and stop asking:
              </span>
              {modeSwitches.map((s) => (
                <DialogButton
                  key={s.mode}
                  onClick={() => onEnableMode?.(s.mode)}
                  bg={s.bg}
                  title={s.title}
                >
                  {s.label}
                </DialogButton>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** Primary answer: takes the free width beside its secondary partner. */
const primaryBtn: React.CSSProperties = {
  flex: "1 1 240px",
  boxSizing: "border-box",
};
/** Its partner, and the "back out" answers: only as wide as their label. */
const secondaryBtn: React.CSSProperties = {
  flex: "0 0 auto",
  boxSizing: "border-box",
};
/** Grid cells: fill the column so the row reads as one block of choices. */
const fullWidthBtn: React.CSSProperties = {
  width: "100%",
  textAlign: "left" as const,
  boxSizing: "border-box" as const,
};
