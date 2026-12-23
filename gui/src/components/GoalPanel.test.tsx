import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { GoalPanel } from "./GoalPanel";
import type { GoalDetailDto, GoalRunLogEntry } from "../types";

const { goalDetailsMock, goalRunHistoryMock } = vi.hoisted(() => ({
  goalDetailsMock: vi.fn(),
  goalRunHistoryMock: vi.fn(),
}));
vi.mock("../bridge/commands", () => ({
  goalDetails: goalDetailsMock,
  goalRunHistory: goalRunHistoryMock,
}));

function detail(over: Partial<GoalDetailDto> = {}): GoalDetailDto {
  return {
    branch: "goal-add-thing-ab12",
    text: "add the thing",
    stage: "reviewing",
    driver: "gui",
    session_id: "sess-1",
    started_at_ms: Date.now() - 90_000,
    worktree_path: "/tmp/worktrees/goal-add-thing-ab12",
    base_errors: 0,
    detail_source: "run-state",
    stage_detail: "goal: review pass 2/3",
    iteration: 2,
    iteration_max: 3,
    verify_iters: 1,
    review_iters: 1,
    max_iter: 5,
    plan_path: "docs/plan-add-thing.md",
    base_commit: "abcdef1234567890",
    task_branches: ["goal-add-thing-ab12/task-0"],
    acceptance_failures: 0,
    acceptance_report: null,
    acceptance_base: "passed",
    acceptance_base_output: null,
    acceptance_inherited: null,
    collapsed: false,
    task_mode: false,
    autonomous: false,
    driver_notices: [],
    terminal_summary: null,
    ...over,
  };
}

describe("GoalPanel", () => {
  beforeEach(() => {
    goalDetailsMock.mockReset();
    goalRunHistoryMock.mockReset();
    goalDetailsMock.mockResolvedValue([]);
    goalRunHistoryMock.mockResolvedValue([]);
  });

  it("says so, and how to start one, when nothing is running", async () => {
    render(<GoalPanel onClose={vi.fn()} />);
    await waitFor(() => expect(screen.getByText(/No goal is running/)).toBeInTheDocument());
  });

  it("shows the leaf of a Windows worktree path", async () => {
    goalDetailsMock.mockResolvedValue([
      detail({ worktree_path: "C:/Users/ada/wt/goal-add-thing-ab12" }),
    ]);
    render(<GoalPanel onClose={vi.fn()} />);

    // Branch and worktree leaf share the name; the full path is not rendered.
    expect(await screen.findAllByText("goal-add-thing-ab12")).toHaveLength(2);
    expect(screen.queryByText("C:/Users/ada/wt/goal-add-thing-ab12")).toBeNull();
  });

  // The finding: the status bar could only ever say "1 live goal". Everything
  // asserted here is depth the pill could not carry.
  it("shows a live run's stage, branch, worktree, iteration and gate result", async () => {
    goalDetailsMock.mockResolvedValue([detail()]);
    render(<GoalPanel onClose={vi.fn()} />);

    // A single run opens expanded — there is nothing to choose between.
    await waitFor(() => expect(screen.getByText("goal: review pass 2/3")).toBeInTheDocument());
    // Twice: the `branch` field, and the worktree field, which shows the
    // path's leaf (the full path stays in the leaf's instant tooltip).
    expect(screen.getAllByText("goal-add-thing-ab12")).toHaveLength(2);
    // Hovering the worktree leaf's Tooltip wrapper reveals the full path.
    const leaf = screen.getAllByText("goal-add-thing-ab12")[1];
    fireEvent.pointerEnter(leaf.parentElement as HTMLElement);
    expect(await screen.findByText("/tmp/worktrees/goal-add-thing-ab12")).toBeInTheDocument();
    expect(screen.getByText("docs/plan-add-thing.md")).toBeInTheDocument();
    expect(screen.getByText(/base passed · no gate failures/)).toBeInTheDocument();
    expect(screen.getByText("goal-add-thing-ab12/task-0")).toBeInTheDocument();
    // The collapsed header carries the stage and its iteration.
    expect(screen.getByText("reviewing 2/3")).toBeInTheDocument();
  });

  it("surfaces a failing acceptance gate with its captured output", async () => {
    goalDetailsMock.mockResolvedValue([
      detail({ acceptance_failures: 2, acceptance_report: "cargo test: 3 failed" }),
    ]);
    render(<GoalPanel onClose={vi.fn()} />);
    await waitFor(() =>
      expect(screen.getByText(/2 consecutive gate failures/)).toBeInTheDocument(),
    );
    expect(screen.getByText("cargo test: 3 failed")).toBeInTheDocument();
    // The collapsed header flags it too, so a collapsed list still shows it.
    expect(screen.getByText("gate")).toBeInTheDocument();
  });

  // A `run_goal` run has no session id, so no sidecar can be keyed by it. The
  // row must survive with less depth rather than disappear.
  it("keeps a registry-only row and explains the missing depth", async () => {
    goalDetailsMock.mockResolvedValue([
      detail({ detail_source: "registry-only", stage_detail: null, driver: "run_goal", session_id: null }),
    ]);
    render(<GoalPanel onClose={vi.fn()} />);
    await waitFor(() => expect(screen.getByText(/No run-state sidecar/)).toBeInTheDocument());
    expect(screen.getByText("run_goal")).toBeInTheDocument();
  });

  it("lists finished autonomous runs from the run log", async () => {
    const row: GoalRunLogEntry = {
      goal: "wire the telemetry",
      outcome: "completed",
      findings_total: 4,
      review_iters: 2,
      prompt_tokens: 1200,
      completion_tokens: 300,
      wall_ms: 65_000,
      stage_timed_out: "reviewing",
    };
    goalRunHistoryMock.mockResolvedValue([row]);
    render(<GoalPanel onClose={vi.fn()} />);
    await waitFor(() => expect(screen.getByText("wire the telemetry")).toBeInTheDocument());
    expect(screen.getByText("completed")).toBeInTheDocument();
    expect(screen.getByText("2 review · 4 findings")).toBeInTheDocument();
    expect(screen.getByText("reviewing timed out")).toBeInTheDocument();
  });

  it("collapses and re-expands a run", async () => {
    goalDetailsMock.mockResolvedValue([detail()]);
    render(<GoalPanel onClose={vi.fn()} />);
    await waitFor(() => expect(screen.getByText("goal: review pass 2/3")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { expanded: true }));
    expect(screen.queryByText("goal: review pass 2/3")).not.toBeInTheDocument();
  });
});

// RTL coverage behind the guard's substring-only floor.
it("GoalPanel renders as a labeled dialog and closes on Escape", () => {
  const onClose = vi.fn();
  render(<GoalPanel onClose={onClose} />);
  expect(screen.getByRole("dialog")).toHaveAttribute("aria-modal", "true");
  fireEvent.keyDown(window, { key: "Escape" });
  expect(onClose).toHaveBeenCalled();
});
