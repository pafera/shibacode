import { beforeEach, describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ApprovalModal } from "./ApprovalModal";

// The modal now asks core for a change preview on mount. There is no
// Tauri host under jsdom, so the bridge is stubbed; the default is the empty
// result — "this tool writes no files" — which is what keeps every pre-existing
// assertion below about the argument table true.
// `vi.hoisted` because `vi.mock`'s factory runs before this module's own
// top-level bindings are initialised.
const { approvalPreviewMock } = vi.hoisted(() => ({ approvalPreviewMock: vi.fn() }));
vi.mock("../bridge/commands", () => ({ approvalPreview: approvalPreviewMock }));

describe("ApprovalModal", () => {
  beforeEach(() => {
    approvalPreviewMock.mockReset();
    approvalPreviewMock.mockResolvedValue([]);
  });

  const mockReq = {
    tool_name: "write_file",
    arguments: '{"path": "/tmp/test.txt"}',
    reason: "write to /tmp/test.txt",
    cacheable: true,
    directory_cacheable: true,
    file_cacheable: false,
    parent_dir_cacheable: false,
    binary_candidate: null,
    glob_candidate: null,
    // QUA-6: resolved in core (`agent_types::approval_meta`) and carried on the
    // approval event. The component classifies nothing itself, so every test
    // states the classification rather than implying it from the tool name.
    meta: { destructive: true, editable_field: null, prose_field: null, hidden_fields: [], hunk_selectable: false },
  };

  /** A `bash` request: destructive by needle, and editable (UX-2). */
  const bashReq = {
    ...mockReq,
    tool_name: "bash",
    arguments: JSON.stringify({ command: "rm -rf build/" }),
    reason: "outside project",
    meta: { destructive: true, editable_field: "command", prose_field: null, hidden_fields: [], hunk_selectable: false },
  };

  it("renders with dialog ARIA attributes", () => {
    const onDecide = vi.fn();
    render(<ApprovalModal cwd="/tmp" req={mockReq} onDecide={onDecide} />);
    const dialog = screen.getByRole("dialog");
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveAttribute("aria-label", "Tool approval");
  });

  it("calls onDecide with 'approve' when Approve button clicked", () => {
    const onDecide = vi.fn();
    render(<ApprovalModal cwd="/tmp" req={mockReq} onDecide={onDecide} />);
    fireEvent.click(screen.getByText("Approve"));
    expect(onDecide).toHaveBeenCalledWith("approve");
  });

  it("calls onDecide with 'deny' on Escape key", () => {
    const onDecide = vi.fn();
    render(<ApprovalModal cwd="/tmp" req={mockReq} onDecide={onDecide} />);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onDecide).toHaveBeenCalledWith("deny");
  });

  // Enter → approve is implemented by focus, not by a keydown listener: the
  // browser activates a focused button on Enter by itself. So the assertion
  // that matters is *which* button holds focus when the dialog opens — a
  // keydown test would have to fake a target the real app never produces
  // (`fireEvent.keyDown(window)` yields `target === window`, but a real
  // keypress targets whatever `useFocusTrap` focused).
  it("focuses Approve on open, so Enter confirms rather than denies", async () => {
    const onDecide = vi.fn();
    render(<ApprovalModal cwd="/tmp" req={mockReq} onDecide={onDecide} />);
    await waitFor(() => expect(screen.getByText("Approve")).toHaveFocus());
    expect(onDecide).not.toHaveBeenCalled();
  });

  it("calls onDecide with 'deny' when backdrop clicked", () => {
    const onDecide = vi.fn();
    render(<ApprovalModal cwd="/tmp" req={mockReq} onDecide={onDecide} />);
    const overlay = screen.getByRole("dialog");
    // Click the overlay itself, not a child
    fireEvent.click(overlay, { target: overlay });
    expect(onDecide).toHaveBeenCalledWith("deny");
  });

  it("renders the reason text", () => {
    const onDecide = vi.fn();
    render(<ApprovalModal cwd="/tmp" req={mockReq} onDecide={onDecide} />);
    expect(screen.getByText("write to /tmp/test.txt")).toBeInTheDocument();
  });

  it("shows session-approve button when cacheable is true", () => {
    const onDecide = vi.fn();
    render(<ApprovalModal cwd="/tmp" req={mockReq} onDecide={onDecide} />);
    expect(screen.getByText("Approve for this session")).toBeInTheDocument();
  });

  it("hides session-approve button when cacheable is false", () => {
    const onDecide = vi.fn();
    render(<ApprovalModal cwd="/tmp" req={{ ...mockReq, cacheable: false }} onDecide={onDecide} />);
    expect(screen.queryByText("Approve for this session")).not.toBeInTheDocument();
  });

  it("shows binary always/never buttons only with a binary candidate", () => {
    const onDecide = vi.fn();
    const { rerender } = render(
      <ApprovalModal cwd="/tmp" req={{ ...mockReq, binary_candidate: "git" }} onDecide={onDecide} />,
    );
    fireEvent.click(screen.getByText("Always allow `git` commands"));
    expect(onDecide).toHaveBeenCalledWith("approve_always_binary");
    fireEvent.click(screen.getByText("Never allow `git` commands"));
    expect(onDecide).toHaveBeenCalledWith("deny_always_binary");
    rerender(<ApprovalModal cwd="/tmp" req={mockReq} onDecide={onDecide} />);
    expect(screen.queryByText(/allow `git` commands/)).not.toBeInTheDocument();
  });

  it("shows path always/never buttons only with a glob candidate", () => {
    const onDecide = vi.fn();
    const { rerender } = render(
      <ApprovalModal cwd="/tmp" req={{ ...mockReq, glob_candidate: "/tmp/test.txt" }} onDecide={onDecide} />,
    );
    fireEvent.click(screen.getByText("Always allow this path"));
    expect(onDecide).toHaveBeenCalledWith("approve_always_glob");
    fireEvent.click(screen.getByText("Never allow this path"));
    expect(onDecide).toHaveBeenCalledWith("deny_always_glob");
    rerender(<ApprovalModal cwd="/tmp" req={mockReq} onDecide={onDecide} />);
    expect(screen.queryByText("Always allow this path")).not.toBeInTheDocument();
  });

  it("renders the plan markdown and plan title for exit_plan_mode", () => {
    const onDecide = vi.fn();
    const planReq = {
      ...mockReq,
      tool_name: "exit_plan_mode",
      arguments: JSON.stringify({ plan: "1. edit foo.rs\n2. run tests" }),
      reason: "plan approval",
      cacheable: false,
      directory_cacheable: false,
      meta: { destructive: false, editable_field: null, prose_field: "plan", hidden_fields: [], hunk_selectable: false },
    };
    render(<ApprovalModal cwd="/tmp" req={planReq} onDecide={onDecide} />);
    expect(screen.getByText("Plan approval — exit plan mode")).toBeInTheDocument();
    // The plan body is rendered verbatim (not the JSON args table).
    expect(screen.getByText(/1\. edit foo\.rs/)).toBeInTheDocument();
    // Approve/Deny still work through the standard decision channel.
    fireEvent.click(screen.getByText("Approve"));
    expect(onDecide).toHaveBeenCalledWith("approve");
  });

  it("falls back to the args table when exit_plan_mode args are malformed", () => {
    const onDecide = vi.fn();
    const badReq = {
      ...mockReq,
      tool_name: "exit_plan_mode",
      arguments: "not json",
      meta: { destructive: false, editable_field: null, prose_field: "plan", hidden_fields: [], hunk_selectable: false },
    };
    render(<ApprovalModal cwd="/tmp" req={badReq} onDecide={onDecide} />);
    expect(screen.getByText("Tool approval required")).toBeInTheDocument();
  });

  // The finding was that a write/edit approval showed no diff at all.
  // The diff text itself is core's; what this asserts is that the modal asks
  // for it with the pending call's own arguments and renders what comes back.
  it("renders the core-computed change preview for a file-writing call", async () => {
    approvalPreviewMock.mockResolvedValueOnce([
      {
        path: "src/a.rs",
        kind: "edit",
        summary: "edit src/a.rs — 1 edit, +1 −1",
        diff: "--- a/src/a.rs\n+++ b/src/a.rs\n@@ -1,1 +1,1 @@\n-old line\n+new line\n",
        added: 1,
        removed: 1,
        applied: true,
        truncated: false,
      },
    ]);
    render(<ApprovalModal cwd="/repo" req={mockReq} onDecide={vi.fn()} />);
    expect(approvalPreviewMock).toHaveBeenCalledWith("/repo", mockReq.tool_name, mockReq.arguments);
    await waitFor(() =>
      expect(screen.getByText("edit src/a.rs — 1 edit, +1 −1")).toBeInTheDocument(),
    );
    expect(screen.getByText("-old line")).toBeInTheDocument();
    expect(screen.getByText("+new line")).toBeInTheDocument();
  });

  // The degrade path: a binary or oversized target comes back with an empty
  // `diff`, and the summary must stand on its own rather than leaving a blank.
  it("shows a summary-only preview when core withheld the diff", async () => {
    approvalPreviewMock.mockResolvedValueOnce([
      {
        path: "logo.png",
        kind: "overwrite",
        summary: "overwrite logo.png — the file on disk is not valid UTF-8 (binary)",
        diff: "",
        added: 0,
        removed: 0,
        applied: false,
        truncated: false,
      },
    ]);
    render(<ApprovalModal cwd="/repo" req={mockReq} onDecide={vi.fn()} />);
    await waitFor(() => expect(screen.getByText(/not valid UTF-8/)).toBeInTheDocument());
    expect(document.querySelector(".unified-diff")).toBeNull();
  });

  // A preview that cannot be produced must never take the decision with it.
  it("still offers Approve/Deny when the preview call rejects", async () => {
    approvalPreviewMock.mockRejectedValueOnce(new Error("no tauri host"));
    const onDecide = vi.fn();
    render(<ApprovalModal cwd="/repo" req={mockReq} onDecide={onDecide} />);
    await waitFor(() => expect(screen.getByText(/change preview unavailable/)).toBeInTheDocument());
    fireEvent.click(screen.getByText("Approve"));
    expect(onDecide).toHaveBeenCalledWith("approve");
  });

  // The footer used to be the last child of the scroller, with the body capped
  // by `calc(90vh - 220px)` — on a long diff the answers scrolled out of reach,
  // on a short one the cap left dead space. The panel is a flex column now:
  // one scroll region, and the answers pinned outside it.
  //
  // The caps are `%`, not `vh`/`vw`: the dialog sits inside App's zoom wrapper
  // (`transform: scale(factor)` sized `100/factor vw x 100/factor vh`), so `vh`
  // is the *unscaled* viewport and gets scaled a second time — at 120% zoom a
  // `90vh` panel became 108vh of screen and the buttons landed below the
  // window. Percentages resolve against the overlay, which tracks the visible
  // viewport at every zoom.
  it("scrolls only the body, keeping the answers pinned", () => {
    const onDecide = vi.fn();
    render(
      <ApprovalModal
        cwd="/tmp"
        req={{ ...mockReq, arguments: JSON.stringify({ command: "x".repeat(5000) }) }}
        onDecide={onDecide}
      />,
    );
    const dialog = screen.getByRole("dialog");
    const panel = dialog.firstElementChild as HTMLElement;
    expect(panel).toHaveStyle({ maxWidth: "95%", maxHeight: "90%", overflow: "hidden" });

    const body = screen.getByTestId("approval-body");
    expect(body).toHaveStyle({ overflowY: "auto" });
    expect(body.style.maxHeight).toBe("");

    const footer = screen.getByTestId("approval-footer");
    // A sibling, not a descendant: scrolling the body can never move it.
    expect(body.contains(footer)).toBe(false);
    expect(panel.contains(footer)).toBe(true);
    expect(screen.getByText("Approve")).toBeInTheDocument();
  });

  // ── QUA-6: the classification comes from core, not from a list here ──

  it("shows the destructive chip when core says the call is destructive", () => {
    render(<ApprovalModal cwd="/tmp" req={bashReq} onDecide={vi.fn()} />);
    expect(screen.getByText(/DESTRUCTIVE/)).toBeInTheDocument();
  });

  it("hides the destructive chip when core says it is read-only", () => {
    const safe = { ...bashReq, meta: { ...bashReq.meta, destructive: false } };
    render(<ApprovalModal cwd="/tmp" req={safe} onDecide={vi.fn()} />);
    expect(screen.queryByText(/DESTRUCTIVE/)).not.toBeInTheDocument();
  });

  // ── UX-2: amend the command instead of denying and re-prompting ─────────

  it("offers the editor only for a call core marked editable", () => {
    const { rerender } = render(<ApprovalModal cwd="/tmp" req={bashReq} onDecide={vi.fn()} />);
    expect(screen.getByText("Edit the command before approving…")).toBeInTheDocument();
    rerender(<ApprovalModal cwd="/tmp" req={mockReq} onDecide={vi.fn()} />);
    expect(screen.queryByText("Edit the command before approving…")).not.toBeInTheDocument();
  });

  it("approves the edited text, not the model's command", () => {
    const onDecide = vi.fn();
    render(<ApprovalModal cwd="/tmp" req={bashReq} onDecide={onDecide} />);
    fireEvent.click(screen.getByText("Edit the command before approving…"));
    const input = screen.getByLabelText(/Edit command/) as HTMLInputElement;
    // Seeded with the model's own text: amending is fixing, not retyping.
    expect(input.value).toBe("rm -rf build/");
    fireEvent.change(input, { target: { value: "rm foo.tmp" } });
    fireEvent.click(screen.getByText("Approve the edited command"));
    expect(onDecide).toHaveBeenCalledWith("approve_edited", "rm foo.tmp");
  });

  it("Escape closes the editor rather than denying the call", () => {
    const onDecide = vi.fn();
    render(<ApprovalModal cwd="/tmp" req={bashReq} onDecide={onDecide} />);
    fireEvent.click(screen.getByText("Edit the command before approving…"));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onDecide).not.toHaveBeenCalled();
    expect(screen.queryByLabelText(/Edit command/)).not.toBeInTheDocument();
    // And a second Escape, with the editor closed, still denies.
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onDecide).toHaveBeenCalledWith("deny");
  });

  // Per-hunk approval. Offered only when core split every file.
  const twoHunkPreview = [
    {
      path: "src/a.rs",
      kind: "edit",
      summary: "edit src/a.rs — 2 edits, +2 −2",
      diff: "--- a/src/a.rs\n+++ b/src/a.rs\n",
      added: 2,
      removed: 2,
      applied: true,
      truncated: false,
      hunks: [
        { header: "@@ -1,4 +1,4 @@", diff: "@@ -1,4 +1,4 @@\n-first old\n+first new\n", added: 1, removed: 1 },
        { header: "@@ -20,4 +20,4 @@", diff: "@@ -20,4 +20,4 @@\n-second old\n+second new\n", added: 1, removed: 1 },
      ],
    },
  ];
  const editReq = {
    ...mockReq,
    tool_name: "edit_file",
    meta: { destructive: true, editable_field: null, prose_field: null, hidden_fields: [], hunk_selectable: true },
  };

  it("sends the hunk mask when some hunks are unticked", async () => {
    approvalPreviewMock.mockResolvedValueOnce(twoHunkPreview);
    const onDecide = vi.fn();
    render(<ApprovalModal cwd="/repo" req={editReq} onDecide={onDecide} />);
    fireEvent.click(await screen.findByText("Choose hunks to approve…"));
    expect(screen.getByTestId("hunk-picker")).toBeInTheDocument();
    // Grants are withdrawn while picking: they would say more than the user did.
    expect(screen.queryByText("Approve for this session")).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("src/a.rs hunk 2 of 2"));
    fireEvent.click(screen.getByText("Approve the selected hunks (1 of 2)"));
    expect(onDecide).toHaveBeenCalledWith("approve_hunks", undefined, [[true, false]]);
  });

  it("cannot approve zero hunks, and Escape backs out instead of denying", async () => {
    approvalPreviewMock.mockResolvedValueOnce(twoHunkPreview);
    const onDecide = vi.fn();
    render(<ApprovalModal cwd="/repo" req={editReq} onDecide={onDecide} />);
    fireEvent.click(await screen.findByText("Choose hunks to approve…"));
    fireEvent.click(screen.getByLabelText("src/a.rs hunk 1 of 2"));
    fireEvent.click(screen.getByLabelText("src/a.rs hunk 2 of 2"));
    expect(screen.getByText("Approve the selected hunks (0 of 2)").closest("button")).toBeDisabled();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onDecide).not.toHaveBeenCalled();
    expect(screen.queryByTestId("hunk-picker")).not.toBeInTheDocument();
    // Whole-call approval is untouched.
    fireEvent.click(screen.getByText("Approve"));
    expect(onDecide).toHaveBeenCalledWith("approve");
  });

  it("does not offer hunks when core did not split every file", async () => {
    approvalPreviewMock.mockResolvedValueOnce([{ ...twoHunkPreview[0], hunks: [] }]);
    render(<ApprovalModal cwd="/repo" req={editReq} onDecide={vi.fn()} />);
    await screen.findByText("edit src/a.rs — 2 edits, +2 −2");
    expect(screen.queryByText("Choose hunks to approve…")).not.toBeInTheDocument();
  });

  it("does not offer hunks when the meta says the call is not hunk-selectable", async () => {
    approvalPreviewMock.mockResolvedValueOnce(twoHunkPreview);
    render(<ApprovalModal cwd="/repo" req={mockReq} onDecide={vi.fn()} />);
    await screen.findByText("edit src/a.rs — 2 edits, +2 −2");
    expect(screen.queryByText("Choose hunks to approve…")).not.toBeInTheDocument();
  });

  // ── "Stop asking" mode switches (the TUI's [M]/[C], as buttons) ─────────

  it("offers no mode switch when nothing can act on it", () => {
    render(<ApprovalModal cwd="/tmp" req={mockReq} onDecide={vi.fn()} />);
    expect(screen.queryByTestId("mode-switches")).not.toBeInTheDocument();
  });

  it("offers both switches while both modes are off", () => {
    render(<ApprovalModal cwd="/tmp" req={mockReq} onDecide={vi.fn()} onEnableMode={vi.fn()} />);
    expect(screen.getByText("Agent mode — no more prompts")).toBeInTheDocument();
    expect(screen.getByText("Auto-approve in project")).toBeInTheDocument();
  });

  it("offers only the switch whose mode is off", () => {
    render(
      <ApprovalModal cwd="/tmp" req={mockReq} onDecide={vi.fn()} onEnableMode={vi.fn()} agentMode />,
    );
    expect(screen.queryByText("Agent mode — no more prompts")).not.toBeInTheDocument();
    expect(screen.getByText("Auto-approve in project")).toBeInTheDocument();
  });

  // A `no_bypass` subagent runs with its own bypass flags pinned to false, so a
  // session-wide switch here would approve this call and change nothing after.
  it("offers neither switch on a subagent's prompt", () => {
    render(
      <ApprovalModal
        cwd="/tmp"
        req={{ ...mockReq, subagent_id: 4 }}
        onDecide={vi.fn()}
        onEnableMode={vi.fn()}
      />,
    );
    expect(screen.queryByTestId("mode-switches")).not.toBeInTheDocument();
  });

  it("reports the switch instead of a decision, so the caller can order the two", () => {
    const onDecide = vi.fn();
    const onEnableMode = vi.fn();
    render(<ApprovalModal cwd="/tmp" req={mockReq} onDecide={onDecide} onEnableMode={onEnableMode} />);
    fireEvent.click(screen.getByText("Agent mode — no more prompts"));
    expect(onEnableMode).toHaveBeenCalledWith("agent");
    // Not a decision: the caller sets the mode first, then approves.
    expect(onDecide).not.toHaveBeenCalled();
  });
});
